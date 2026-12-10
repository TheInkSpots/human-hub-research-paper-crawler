import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    ensureProquestAccountId,
    extractCanonicalHost,
    fromCuhkEasyAccessUrl,
    isCuhkProxyHost,
    normalizeCanonicalUrl,
    toCuhkEasyAccessUrl,
} from '../src/auth/proxy-url.js';
import { detectAuthState, isLoginRedirectUrl } from '../src/auth/session-guard.js';

describe('CUHK Easy Access proxy URL utilities', () => {
    const proxyPrefix = 'https://easyaccess1.lib.cuhk.edu.hk/login?url=';

    it('rewrites canonical publisher URLs through CUHK Easy Access and round-trips cleanly', () => {
        const canonical = 'https://www.cambridge.org/core/journals/antiquity/article/123';
        const proxied = toCuhkEasyAccessUrl(canonical, proxyPrefix);
        assert.equal(
            proxied,
            `https://easyaccess1.lib.cuhk.edu.hk/login?url=${encodeURIComponent(canonical)}`,
        );
        assert.equal(fromCuhkEasyAccessUrl(proxied), canonical);
        assert.equal(extractCanonicalHost(proxied), 'www.cambridge.org');
    });

    it('restores hyphenated EZproxy hostnames for Yale eHRAF and PDC Philosophy Online', () => {
        const yaleProxied =
            'https://ehrafarchaeology-yale-edu.easyaccess1.lib.cuhk.edu.hk/ehrafa/tradition';
        assert.equal(isCuhkProxyHost(new URL(yaleProxied).hostname), true);
        assert.equal(
            fromCuhkEasyAccessUrl(yaleProxied),
            'https://ehrafarchaeology.yale.edu/ehrafa/tradition',
        );
        assert.equal(extractCanonicalHost(yaleProxied), 'ehrafarchaeology.yale.edu');

        const pdcProxied =
            'https://www-pdcnet-org.easyaccess1.lib.cuhk.edu.hk/PDC_Viewentries-ng/index.jsp';
        assert.equal(
            fromCuhkEasyAccessUrl(pdcProxied),
            'https://www.pdcnet.org/PDC_Viewentries-ng/index.jsp',
        );
        assert.equal(extractCanonicalHost(pdcProxied), 'www.pdcnet.org');
    });

    it('preserves ProQuest accountid=10371 and strips session tracking params on canonicalization', () => {
        const raw =
            'https://www.proquest.com/philosophersindex/index?parentSessionId=abc123&utm_source=test';
        const withAccount = ensureProquestAccountId(raw, '10371');
        assert.match(withAccount, /accountid=10371/);

        const cleaned = normalizeCanonicalUrl(withAccount);
        assert.equal(cleaned, 'https://www.proquest.com/philosophersindex/index?accountid=10371');
    });
});

describe('institutional session guard', () => {
    it('detects CUHK SSO and EZproxy login redirects', () => {
        assert.equal(
            isLoginRedirectUrl('https://easyaccess1.lib.cuhk.edu.hk/login?url=https://jstor.org'),
            true,
        );
        assert.equal(isLoginRedirectUrl('https://sts.cuhk.edu.hk/adfs/ls/'), true);
        assert.equal(isLoginRedirectUrl('https://login.microsoftonline.com/common/oauth2'), true);

        const state = detectAuthState({
            finalUrl: 'https://easyaccess1.lib.cuhk.edu.hk/login?url=https%3A%2F%2Fjstor.org',
            statusCode: 200,
            authMode: 'ezproxy',
        });
        assert.equal(state.status, 'auth_expired');
    });

    it('detects rate limits, Cloudflare CAPTCHA, and paywall fallbacks', () => {
        assert.equal(
            detectAuthState({
                finalUrl: 'https://academic.oup.com/past/article/1',
                statusCode: 429,
                authMode: 'ezproxy',
            }).status,
            'rate_limited',
        );

        assert.equal(
            detectAuthState({
                finalUrl: 'https://www.jstor.org/stable/1234',
                statusCode: 200,
                html: '<html><title>Just a moment...</title><body>cf-browser-verification</body></html>',
                authMode: 'ezproxy',
            }).status,
            'captcha_challenge',
        );

        assert.equal(
            detectAuthState({
                finalUrl: 'https://www.cambridge.org/core/article/1',
                statusCode: 200,
                html: '<html><body>Access through your institution or Purchase PDF</body></html>',
                authMode: 'ezproxy',
                hasFullTextLink: false,
            }).status,
            'paywalled',
        );

        assert.equal(
            detectAuthState({
                finalUrl: 'https://www.cambridge.org/core/article/1',
                statusCode: 200,
                html: '<html><body>Access provided by The Chinese University of Hong Kong. Download PDF</body></html>',
                authMode: 'ezproxy',
                hasFullTextLink: true,
            }).status,
            'ok',
        );
    });
});
