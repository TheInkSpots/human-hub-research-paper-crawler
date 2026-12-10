import { extractStructuredHtmlArticle } from '../extractors/html-article.js';
import type { PaperMetadata, StructuredArticleBody } from '../schemas.js';
import {
    extractGenericAcademicMetadata,
    findGenericFullTextTargets,
} from './generic.js';
import {
    matchesAnyDomain,
    resolveHref,
    type ExtractContext,
    type FullTextTargets,
    type SiteAdapter,
} from './types.js';

export class BrillDeGruyterAdapter implements SiteAdapter {
    public readonly id = 'brill-degruyter';
    public readonly domains = ['brill.com', 'degruyter.com', 'degruyterbrill.com'];
    public readonly authStrategy = 'ezproxy' as const;
    public readonly minDelayMs = 12_000;

    public canHandle(canonicalHost: string): boolean {
        return matchesAnyDomain(canonicalHost, this.domains);
    }

    public async extractMetadata(ctx: ExtractContext): Promise<Partial<PaperMetadata>> {
        const base = extractGenericAcademicMetadata(ctx);
        const host = new URL(ctx.canonicalUrl).hostname.toLowerCase();
        const defaultPublisher = host.includes('brill') ? 'Brill' : 'De Gruyter';

        return {
            ...base,
            publisher: base.publisher ?? defaultPublisher,
            sourceDatabase: host.includes('brill') ? 'brill' : 'degruyter',
        };
    }

    public async findFullTextTargets(ctx: ExtractContext): Promise<FullTextTargets> {
        const generic = findGenericFullTextTargets(ctx);
        const { $, url } = ctx;

        const pdfHref =
            resolveHref(
                $(
                    'a[href*="/downloadpdf/"], a.downloadPdf, a[data-qa="download-pdf"], a[href$="/pdf"]',
                )
                    .first()
                    .attr('href'),
                url,
            ) ?? generic.pdfUrl;

        return {
            pdfUrl: pdfHref,
            htmlFullTextUrl: generic.htmlFullTextUrl,
            requiresBrowserClick: false,
        };
    }

    public async extractHtmlBody(ctx: ExtractContext): Promise<StructuredArticleBody | null> {
        return extractStructuredHtmlArticle(ctx.html, {
            articleRoot: ['.articleBody', '.article-body', '.chapter-content', '#contentBody'],
            abstract: ['.abstract', '.article-abstract'],
            footnotes: ['.footnotes li', '.fn-group .fn'],
            references: ['.ref-list li', '.bibliography li'],
        });
    }
}
