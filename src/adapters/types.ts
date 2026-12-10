import type * as cheerio from 'cheerio';
import type { Page } from 'playwright';
import type { PaperMetadata, StructuredArticleBody } from '../schemas.js';

export type AdapterAuthStrategy = 'none' | 'ezproxy' | 'shibboleth' | 'api-key';

export interface ExtractContext {
    /** Actual page URL (may be proxied via CUHK Easy Access). */
    url: string;
    /** Canonical publisher URL with proxy wrapper removed. */
    canonicalUrl: string;
    /** Raw HTML string of the loaded page. */
    html: string;
    /** Pre-loaded Cheerio DOM instance for efficient querying. */
    $: cheerio.CheerioAPI;
}

export interface FullTextTargets {
    pdfUrl?: string;
    htmlFullTextUrl?: string;
    requiresBrowserClick?: boolean;
    pdfClickSelector?: string;
}

export interface AdapterDownloadContext {
    page: Page;
    targets: FullTextTargets;
    outputPath: string;
}

export interface DownloadResult {
    filePath: string;
    byteSize: number;
    sha256: string;
    method: 'direct_http' | 'context_request' | 'browser_download' | 'response_intercept';
}

export interface SiteAdapter {
    readonly id: string;
    readonly domains: string[];
    readonly authStrategy: AdapterAuthStrategy;
    readonly minDelayMs: number;

    canHandle(canonicalHost: string): boolean;
    extractMetadata(ctx: ExtractContext): Promise<Partial<PaperMetadata>>;
    findFullTextTargets(ctx: ExtractContext): Promise<FullTextTargets>;
    extractHtmlBody?(ctx: ExtractContext): Promise<StructuredArticleBody | null>;
    /** Optional pre-download hook (e.g., dismissing terms modals on JSTOR). */
    prepareDownload?(page: Page): Promise<void>;
}

/**
 * Helper to match a canonical hostname against a list of root domains.
 */
export function matchesAnyDomain(canonicalHost: string, domains: string[]): boolean {
    const normalized = canonicalHost.toLowerCase();
    return domains.some((d) => {
        const domain = d.toLowerCase();
        return normalized === domain || normalized.endsWith(`.${domain}`);
    });
}

/**
 * Resolves a potentially relative href against the current page URL.
 */
export function resolveHref(href: string | undefined, baseUrl: string): string | undefined {
    if (!href) return undefined;
    const trimmed = href.trim();
    if (!trimmed || trimmed.startsWith('javascript:') || trimmed.startsWith('#')) {
        return undefined;
    }
    try {
        return new URL(trimmed, baseUrl).toString();
    } catch {
        return undefined;
    }
}
