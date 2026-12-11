const CUHK_PROXY_HOST_PATTERN = /^(?:(?<encodedHost>.+?)\.)?easyaccess\d*\.lib\.cuhk\.edu\.hk$/i;

/**
 * Known hyphenated host mappings for publishers whose canonical domain contains hyphens,
 * or standard academic hosts for exact lookup during EZproxy host restoration.
 */
const KNOWN_CANONICAL_HOSTS: Record<string, string> = {
    'www-cambridge-org': 'www.cambridge.org',
    'cambridge-org': 'cambridge.org',
    'academic-oup-com': 'academic.oup.com',
    'muse-jhu-edu': 'muse.jhu.edu',
    'www-jstor-org': 'www.jstor.org',
    'jstor-org': 'jstor.org',
    'www-sciencedirect-com': 'www.sciencedirect.com',
    'sciencedirect-com': 'sciencedirect.com',
    'www-proquest-com': 'www.proquest.com',
    'proquest-com': 'proquest.com',
    'ehrafarchaeology-yale-edu': 'ehrafarchaeology.yale.edu',
    'www-pdcnet-org': 'www.pdcnet.org',
    'pdcnet-org': 'pdcnet.org',
    'brill-com': 'brill.com',
    'www-degruyter-com': 'www.degruyter.com',
    'www-degruyterbrill-com': 'www.degruyterbrill.com',
    'link-springer-com': 'link.springer.com',
    'www-tandfonline-com': 'www.tandfonline.com',
    'onlinelibrary-wiley-com': 'onlinelibrary.wiley.com',
    'journals-sagepub-com': 'journals.sagepub.com',
    'journals-uchicago-edu': 'journals.uchicago.edu',
};

/**
 * Open repositories, diamond-OA journals, and resolver domains that should never be routed through CUHK EZproxy.
 */
const NON_PROXIED_OPEN_HOSTS = [
    'figshare.com',
    'arxiv.org',
    'zenodo.org',
    'osf.io',
    'biorxiv.org',
    'medrxiv.org',
    'journals.plos.org',
    'egusphere.copernicus.org',
    'doaj.org',
    'core.ac.uk',
    'philarchive.org',
    'philpapers.org',
    'philsci-archive.pitt.edu',
    'openlibhums.org',
    'openhumanitiesdata.metajnl.com',
    'openarchaeologydata.metajnl.com',
    'archaeologydataservice.ac.uk',
    'scienceopen.com',
    'journals.publishing.umich.edu',
    'hdl.handle.net',
    'doi.org',
    'dx.doi.org',
];

/**
 * Checks whether a hostname belongs to CUHK Easy Access (EZproxy).
 */
export function isCuhkProxyHost(hostname: string): boolean {
    return CUHK_PROXY_HOST_PATTERN.test(hostname.toLowerCase());
}

/**
 * Checks whether a hostname is a public open-access repository or resolver that EZproxy does not proxy.
 */
export function isOpenRepositoryHost(hostname: string): boolean {
    const host = hostname.toLowerCase();
    return NON_PROXIED_OPEN_HOSTS.some((d) => host === d || host.endsWith(`.${d}`));
}

/**
 * Rewrites a canonical publisher URL through the CUHK Easy Access proxy login prefix.
 * Per EZproxy spec:
 * - `?qurl=` expects URL-encoded targets (`encodeURIComponent(url)`) — official CUHK bookmarklet format
 * - `?url=` expects a raw, unencoded target URL
 * If the URL is already proxied or points to CUHK Library itself, returns it unchanged.
 */
export function toCuhkEasyAccessUrl(canonicalUrl: string, proxyPrefix: string): string {
    const parsed = new URL(canonicalUrl);
    if (isCuhkProxyHost(parsed.hostname)) {
        return canonicalUrl;
    }
    if (parsed.hostname.endsWith('.lib.cuhk.edu.hk') || parsed.hostname === 'lib.cuhk.edu.hk') {
        return canonicalUrl;
    }
    if (/[?&]url=$/i.test(proxyPrefix)) {
        return `${proxyPrefix}${canonicalUrl}`;
    }
    return `${proxyPrefix}${encodeURIComponent(canonicalUrl)}`;
}

/**
 * Ensures ProQuest URLs carry CUHK's institutional accountid parameter when applicable.
 */
export function ensureProquestAccountId(urlString: string, accountId: string): string {
    const parsed = new URL(urlString);
    if (parsed.hostname.endsWith('proquest.com') && !parsed.searchParams.has('accountid')) {
        parsed.searchParams.set('accountid', accountId);
    }
    return parsed.toString();
}

/**
 * Recovers the canonical publisher URL from a CUHK Easy Access proxied URL.
 *
 * Supports both:
 * 1. Proxy login entry URLs:
 *    `https://easyaccess.lib.cuhk.edu.hk/login?qurl=https%3A%2F%2Fwww.cambridge.org%2F...`
 *    `https://easyaccess.lib.cuhk.edu.hk/login?url=https://www.cambridge.org/...`
 * 2. Rewritten EZproxy host URLs:
 *    `https://ehrafarchaeology-yale-edu.easyaccess1.lib.cuhk.edu.hk/ehrafa/`
 *    -> `https://ehrafarchaeology.yale.edu/ehrafa/`
 */
export function fromCuhkEasyAccessUrl(proxiedUrl: string): string {
    const normalizedInput = /^https?:\/\//i.test(proxiedUrl.trim())
        ? proxiedUrl.trim()
        : `https://${proxiedUrl.trim()}`;
    const parsed = new URL(normalizedInput);
    const match = CUHK_PROXY_HOST_PATTERN.exec(parsed.hostname.toLowerCase());
    if (!match) {
        return proxiedUrl;
    }

    const encodedHost = match.groups?.encodedHost;

    // Case 1: Login gateway URL (`easyaccess.lib.cuhk.edu.hk/login?qurl=...` or `?url=...`)
    if (!encodedHost) {
        const targetParam = parsed.searchParams.get('qurl') ?? parsed.searchParams.get('url');
        if (targetParam) {
            try {
                return new URL(targetParam).toString();
            } catch {
                return proxiedUrl;
            }
        }
        return proxiedUrl;
    }

    // Case 2: Rewritten EZproxy hostname (`www-pdcnet-org.easyaccess1.lib.cuhk.edu.hk`)
    const restoredHost =
        KNOWN_CANONICAL_HOSTS[encodedHost] ?? encodedHost.replace(/-/g, '.');

    const restored = new URL(normalizedInput);
    restored.hostname = restoredHost;
    return restored.toString();
}

/**
 * Extracts the canonical hostname for adapter routing, stripping CUHK Easy Access wrapping.
 * Accepts either a full URL or a bare hostname safely.
 */
export function extractCanonicalHost(urlInput: string | URL): string {
    const raw = (typeof urlInput === 'string' ? urlInput : urlInput.toString()).trim();
    const asUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const canonical = fromCuhkEasyAccessUrl(asUrl);
    return new URL(canonical).hostname.toLowerCase();
}

/**
 * Strips common tracking and transient cookie-check parameters from canonical URLs
 * for cleaner deduplication.
 */
export function normalizeCanonicalUrl(urlInput: string): string {
    const canonical = fromCuhkEasyAccessUrl(urlInput);
    const parsed = new URL(canonical);
    const trackingParams = [
        'utm_source',
        'utm_medium',
        'utm_campaign',
        'utm_term',
        'utm_content',
        'fbclid',
        'gclid',
        'parentSessionId',
    ];
    for (const key of trackingParams) {
        parsed.searchParams.delete(key);
    }
    // Strip transient Springer cookie-check bounce params (`?error=cookies_not_supported&code=...`)
    if (parsed.searchParams.get('error') === 'cookies_not_supported') {
        parsed.searchParams.delete('error');
        parsed.searchParams.delete('code');
    }
    parsed.hash = '';
    return parsed.toString();
}
