import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Page } from 'playwright';
import {
    ensureProquestAccountId,
    extractCanonicalHost,
    fromCuhkEasyAccessUrl,
    isCuhkProxyHost,
    isOpenRepositoryHost,
    normalizeCanonicalUrl,
    toCuhkEasyAccessUrl,
} from '../src/auth/proxy-url.js';
import { detectAuthState, isLoginRedirectUrl } from '../src/auth/session-guard.js';
import { loadConfig } from '../src/config.js';
import { buildOutboundUrl, resolveRedirectorUrl } from '../src/crawler/orchestrator.js';
import { readSettledPageContent } from '../src/crawler/page-utils.js';

describe('CUHK Easy Access proxy URL utilities', () => {
    const qurlPrefix = 'https://easyaccess.lib.cuhk.edu.hk/login?qurl=';
    const rawUrlPrefix = 'https://easyaccess.lib.cuhk.edu.hk/login?url=';

    it('rewrites canonical publisher URLs through CUHK Easy Access (?qurl= encoded & ?url= raw) and round-trips cleanly', () => {
        const canonical = 'https://www.cambridge.org/core/journals/antiquity/article/123';
        const proxiedQurl = toCuhkEasyAccessUrl(canonical, qurlPrefix);
        assert.equal(
            proxiedQurl,
            `https://easyaccess.lib.cuhk.edu.hk/login?qurl=${encodeURIComponent(canonical)}`,
        );
        assert.equal(fromCuhkEasyAccessUrl(proxiedQurl), canonical);
        assert.equal(extractCanonicalHost(proxiedQurl), 'www.cambridge.org');

        const proxiedRaw = toCuhkEasyAccessUrl(canonical, rawUrlPrefix);
        assert.equal(proxiedRaw, `${rawUrlPrefix}${canonical}`);
        assert.equal(fromCuhkEasyAccessUrl(proxiedRaw), canonical);
    });

    it('handles bare hostnames safely without throwing TypeError: Invalid URL', () => {
        assert.equal(extractCanonicalHost('doi.org'), 'doi.org');
        assert.equal(
            extractCanonicalHost('www-cambridge-org.easyaccess1.lib.cuhk.edu.hk'),
            'www.cambridge.org',
        );
        assert.equal(
            extractCanonicalHost('ehrafarchaeology-yale-edu.easyaccess1.lib.cuhk.edu.hk'),
            'ehrafarchaeology.yale.edu',
        );
    });

    it('does not route public open-access repositories through CUHK EZproxy', () => {
        const config = loadConfig({
            authMode: 'ezproxy',
            cuhkProxyPrefix: qurlPrefix,
        });
        assert.equal(isOpenRepositoryHost('figshare.com'), true);
        assert.equal(isOpenRepositoryHost('www.cambridge.org'), false);

        const figshareUrl = 'https://figshare.com/articles/journal_contribution/test/123';
        assert.equal(buildOutboundUrl(figshareUrl, 'ezproxy', config), figshareUrl);

        const cambridgeUrl = 'https://www.cambridge.org/core/journals/antiquity/article/123';
        assert.match(
            buildOutboundUrl(cambridgeUrl, 'ezproxy', config),
            /^https:\/\/easyaccess\d*\.lib\.cuhk\.edu\.hk\/login\?qurl=/,
        );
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

    it('preserves ProQuest accountid=10371 and strips tracking & Springer cookie-error params', () => {
        const raw =
            'https://www.proquest.com/philosophersindex/index?parentSessionId=abc123&utm_source=test';
        const withAccount = ensureProquestAccountId(raw, '10371');
        assert.match(withAccount, /accountid=10371/);

        const cleaned = normalizeCanonicalUrl(withAccount);
        assert.equal(cleaned, 'https://www.proquest.com/philosophersindex/index?accountid=10371');

        const springerDirty =
            'https://link.springer.com/article/10.1007/s11245-012-9117-z?error=cookies_not_supported&code=14c7dee8-5f99';
        assert.equal(
            normalizeCanonicalUrl(springerDirty),
            'https://link.springer.com/article/10.1007/s11245-012-9117-z',
        );
    });

    it('stops DOI redirect resolution on the first real publisher hop without following anonymous bounces', async () => {
        const calls: string[] = [];
        const fakeFetch = (async (input: string | URL) => {
            const url = input.toString();
            calls.push(url);
            if (url === 'https://doi.org/10.5840/bpej20211228112') {
                return new Response(null, {
                    status: 302,
                    headers: {
                        location:
                            'http://www.pdcnet.org/oom/service?url_ver=Z39.88-2004&rft.imuse_id=bpej_2022_0041_0001_0033_0058',
                    },
                });
            }
            throw new Error(`Should not have followed publisher hop: ${url}`);
        }) as typeof fetch;

        const resolved = await resolveRedirectorUrl(
            'https://doi.org/10.5840/bpej20211228112',
            fakeFetch,
        );
        assert.equal(calls.length, 1);
        assert.equal(
            resolved,
            'http://www.pdcnet.org/oom/service?url_ver=Z39.88-2004&rft.imuse_id=bpej_2022_0041_0001_0033_0058',
        );
    });
});

describe('institutional session guard & redirect settling', () => {
    it('detects CUHK SSO, EZproxy login redirects, and unconfigured EZproxy hosts', () => {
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

        const unconfigured = detectAuthState({
            finalUrl: 'https://easyaccess1.lib.cuhk.edu.hk/login?url=https%3A%2F%2Fexample.org',
            statusCode: 200,
            html: '<html><body>To allow example.org to be used, your EZproxy administrator must first authorize the hostname.</body></html>',
            authMode: 'ezproxy',
        });
        assert.equal(unconfigured.status, 'ezproxy_unconfigured');
    });

    it('retries readSettledPageContent across transient navigation errors and meta-refresh hops', async () => {
        let calls = 0;
        const fakePage = {
            waitForLoadState: async () => {},
            waitForNavigation: async () => null,
            waitForTimeout: async () => {},
            url: () =>
                calls < 3
                    ? 'https://easyaccess.lib.cuhk.edu.hk/login?qurl=...'
                    : 'https://www-cambridge-org.easyaccess1.lib.cuhk.edu.hk/core',
            content: async () => {
                calls += 1;
                if (calls === 1) {
                    throw new Error(
                        'page.content: Unable to retrieve content because the page is navigating and changing the content.',
                    );
                }
                if (calls === 2) {
                    return '<html><head><meta http-equiv="refresh" content="0;url=/core"></head></html>';
                }
                return '<html><body><h1>Cambridge Core</h1></body></html>';
            },
        } as unknown as Page;

        const settled = await readSettledPageContent(fakePage, {
            settleWaitMs: 1,
            networkIdleTimeoutMs: 10,
        });
        assert.equal(calls, 3);
        assert.equal(
            settled.finalUrl,
            'https://www-cambridge-org.easyaccess1.lib.cuhk.edu.hk/core',
        );
        assert.match(settled.html, /Cambridge Core/);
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
