import type { AuthMode } from '../schemas.js';

export type SessionHealthStatus =
    | 'ok'
    | 'auth_expired'
    | 'ezproxy_unconfigured'
    | 'paywalled'
    | 'rate_limited'
    | 'captcha_challenge';

export interface AuthDetectionResult {
    status: SessionHealthStatus;
    reason?: string;
}

export class AuthExpiredError extends Error {
    public readonly targetUrl: string;
    public readonly reason: string;

    constructor(targetUrl: string, reason: string) {
        super(`Institutional session expired on ${targetUrl}: ${reason}`);
        this.name = 'AuthExpiredError';
        this.targetUrl = targetUrl;
        this.reason = reason;
    }
}

export class RateLimitBlockedError extends Error {
    public readonly host: string;
    public readonly statusCode?: number;
    public readonly retryAfterMs?: number;

    constructor(host: string, message: string, statusCode?: number, retryAfterMs?: number) {
        super(message);
        this.name = 'RateLimitBlockedError';
        this.host = host;
        this.statusCode = statusCode;
        this.retryAfterMs = retryAfterMs;
    }
}

const LOGIN_HOST_PATTERNS: RegExp[] = [
    /^sts\.cuhk\.edu\.hk$/i,
    /^login\.cuhk\.edu\.hk$/i,
    /^login\.microsoftonline\.com$/i,
    /^idp\..*cuhk\.edu\.hk$/i,
    /duosecurity\.com$/i,
    /wayf\./i,
    /shibboleth/i,
    /openathens\.net$/i,
];

const LOGIN_URL_PATTERNS: RegExp[] = [
    /easyaccess\d*\.lib\.cuhk\.edu\.hk\/login/i,
    /\/idp\/profile\/SAML2/i,
    /\/Shibboleth\.sso\/Login/i,
    /\/action\/ssostart/i,
    /\/my-account\/institutional-login/i,
];

const EZPROXY_UNCONFIGURED_MARKERS: RegExp[] = [
    /ezproxy administrator must first authorize/i,
    /hostname is not configured in ezproxy/i,
    /need host/i,
    /this resource is not accessible via easy access/i,
];

const CAPTCHA_MARKERS: RegExp[] = [
    /just a moment\.\.\./i,
    /cf-browser-verification/i,
    /challenges\.cloudflare\.com/i,
    /g-recaptcha/i,
    /hcaptcha/i,
    /verify you are human/i,
    /are you a robot/i,
    /perimeterx/i,
];

const PAYWALL_MARKERS: RegExp[] = [
    /access through your institution/i,
    /sign in via institution/i,
    /get access to the full version/i,
    /purchase\s+(this\s+)?(pdf|article|chapter)/i,
    /rent\s+or\s+buy\s+this\s+article/i,
    /you do not have access to this content/i,
];

const ACCESS_GRANTED_MARKERS: RegExp[] = [
    /chinese university of hong kong/i,
    /download\s+pdf/i,
    /view\s+pdf/i,
    /full\s+text\s+html/i,
    /citation_pdf_url/i,
];

export function isLoginRedirectUrl(urlString: string): boolean {
    try {
        const parsed = new URL(urlString);
        const host = parsed.hostname.toLowerCase();
        if (LOGIN_HOST_PATTERNS.some((p) => p.test(host))) {
            return true;
        }
        return LOGIN_URL_PATTERNS.some((p) => p.test(urlString));
    } catch {
        return false;
    }
}

/**
 * Inspects final URL, HTTP status, and HTML content to detect expired university
 * logins, unconfigured EZproxy hosts, anti-bot CAPTCHA interstitials, HTTP rate limits,
 * or paywall fallbacks.
 */
export function detectAuthState(params: {
    finalUrl: string;
    statusCode?: number;
    html?: string;
    authMode: AuthMode;
    hasFullTextLink?: boolean;
}): AuthDetectionResult {
    const { finalUrl, statusCode, html = '', authMode, hasFullTextLink = false } = params;
    const sample = html.slice(0, 60_000);

    if (statusCode === 429) {
        return { status: 'rate_limited', reason: 'HTTP 429 Too Many Requests' };
    }

    // Check unconfigured EZproxy host message BEFORE generic login URL check
    // because EZproxy often renders this error on easyaccess*.lib.cuhk.edu.hk/login
    if (sample.length > 0 && EZPROXY_UNCONFIGURED_MARKERS.some((p) => p.test(sample))) {
        return {
            status: 'ezproxy_unconfigured',
            reason: 'Target host is not configured in CUHK Easy Access (EZproxy)',
        };
    }

    if (isLoginRedirectUrl(finalUrl)) {
        return {
            status: 'auth_expired',
            reason: `Redirected to institutional login/SSO page (${finalUrl})`,
        };
    }

    if (statusCode === 401) {
        return { status: 'auth_expired', reason: 'HTTP 401 Unauthorized' };
    }

    // Check CAPTCHA/bot challenge before generic 403/paywall checks
    if (CAPTCHA_MARKERS.some((pattern) => pattern.test(sample))) {
        return {
            status: 'captcha_challenge',
            reason: 'Anti-bot / CAPTCHA verification page detected',
        };
    }

    if (statusCode === 403) {
        return {
            status: 'rate_limited',
            reason: 'HTTP 403 Forbidden (possible bot block or unauthorized resource)',
        };
    }

    // Check for paywall when institutional auth is active and no direct full-text access is visible
    if (authMode !== 'open-access-only' && !hasFullTextLink && sample.length > 0) {
        const hasPaywallText = PAYWALL_MARKERS.some((p) => p.test(sample));
        const hasAccessMarker = ACCESS_GRANTED_MARKERS.some((p) => p.test(sample));
        if (hasPaywallText && !hasAccessMarker) {
            return {
                status: 'paywalled',
                reason: 'Paywall prompt detected without institutional full-text access',
            };
        }
    }

    return { status: 'ok' };
}
