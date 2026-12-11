import * as cheerio from 'cheerio';
import { fromCuhkEasyAccessUrl, isCuhkProxyHost } from '../auth/proxy-url.js';
import { LibGuideDatabaseSchema, type LibGuideDatabase } from '../schemas.js';
import { resolveHref } from './types.js';

export const DEFAULT_CUHK_LIBGUIDE_URLS = [
    'https://libguides.lib.cuhk.edu.hk/az.php?s=48240',
    'https://libguides.lib.cuhk.edu.hk/archaeology_cultural_heritage',
    'https://libguides.lib.cuhk.edu.hk/west_his_civil',
    'https://libguides.lib.cuhk.edu.hk/chinese_history',
] as const;

/**
 * Parses a CUHK LibGuides A-Z list or subject guide HTML page using Cheerio
 * and returns a normalized list of linked academic databases.
 */
export function parseCuhkLibGuideHtml(
    html: string,
    guideUrl: string,
): LibGuideDatabase[] {
    const $ = cheerio.load(html);
    const subject =
        $('h1#s-lg-guide-name, #s-lg-az-header h1, h1').first().text().replace(/\s+/g, ' ').trim() ||
        undefined;

    const results: LibGuideDatabase[] = [];
    const seen = new Set<string>();

    // Pattern 1: LibGuides A-Z database list items (.s-lg-az-result)
    $('.s-lg-az-result').each((_, el) => {
        const linkEl = $(el).find('.s-lg-az-result-title a, a').first();
        const name = linkEl.text().replace(/\s+/g, ' ').trim();
        const href = resolveHref(linkEl.attr('href'), guideUrl);
        if (!name || !href) return;

        const description =
            $(el).find('.s-lg-az-result-description').text().replace(/\s+/g, ' ').trim() ||
            undefined;

        const key = `${name.toLowerCase()}::${href}`;
        if (seen.has(key)) return;
        seen.add(key);

        const parsedUrl = new URL(href);
        const isProxied = isCuhkProxyHost(parsedUrl.hostname);
        const canonicalUrl = isProxied ? fromCuhkEasyAccessUrl(href) : href;

        const record = LibGuideDatabaseSchema.safeParse({
            name,
            url: href,
            canonicalUrl,
            description,
            guideUrl,
            subject,
            isProxied,
        });
        if (record.success) results.push(record.data);
    });

    // Pattern 2: Subject guide database link lists (direct children only so nested icon lists are skipped)
    $('.s-lg-link-list > li, .s-lg-db-list > li').each((_, el) => {
        const linkEl = $(el).find('a[href]').first();
        const name = linkEl.text().replace(/\s+/g, ' ').trim();
        const href = resolveHref(linkEl.attr('href'), guideUrl);
        if (!name || !href) return;

        // Skip internal navigation anchors on libguides itself
        const parsedUrl = new URL(href);
        if (
            parsedUrl.hostname === 'libguides.lib.cuhk.edu.hk' &&
            !parsedUrl.pathname.startsWith('/go.php')
        ) {
            return;
        }

        const description =
            $(el).find('.s-lg-link-desc, .s-lg-database-desc').text().replace(/\s+/g, ' ').trim() ||
            undefined;

        const key = `${name.toLowerCase()}::${href}`;
        if (seen.has(key)) return;
        seen.add(key);

        const isProxied = isCuhkProxyHost(parsedUrl.hostname);
        const canonicalUrl = isProxied ? fromCuhkEasyAccessUrl(href) : href;

        const record = LibGuideDatabaseSchema.safeParse({
            name,
            url: href,
            canonicalUrl,
            description,
            guideUrl,
            subject,
            isProxied,
        });
        if (record.success) results.push(record.data);
    });

    return results;
}

/**
 * Fetches and parses one or more CUHK LibGuides pages via Tier 1 HTTP + Cheerio.
 */
export async function fetchCuhkLibGuides(
    guideUrls: string[] = [...DEFAULT_CUHK_LIBGUIDE_URLS],
    fetchImpl: typeof fetch = fetch,
): Promise<LibGuideDatabase[]> {
    const all: LibGuideDatabase[] = [];

    for (const guideUrl of guideUrls) {
        const res = await fetchImpl(guideUrl, {
            headers: {
                Accept: 'text/html,application/xhtml+xml',
                'User-Agent': 'human-hub-research-paper/1.0 (CUHK academic discovery)',
            },
        });
        if (!res.ok) {
            throw new Error(`Failed to fetch CUHK LibGuide (${res.status}): ${guideUrl}`);
        }
        const html = await res.text();
        all.push(...parseCuhkLibGuideHtml(html, guideUrl));
    }

    return all;
}
