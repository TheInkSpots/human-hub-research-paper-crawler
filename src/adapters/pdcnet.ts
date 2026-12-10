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

/**
 * Adapter for Philosophy Documentation Center (Philosophy Online)
 * (e.g., https://www-pdcnet-org.easyaccess1.lib.cuhk.edu.hk/PDC_Viewentries-ng/index.jsp).
 */
export class PdcNetAdapter implements SiteAdapter {
    public readonly id = 'pdcnet';
    public readonly domains = ['pdcnet.org'];
    public readonly authStrategy = 'ezproxy' as const;
    public readonly minDelayMs = 10_000;

    public canHandle(canonicalHost: string): boolean {
        return matchesAnyDomain(canonicalHost, this.domains);
    }

    public async extractMetadata(ctx: ExtractContext): Promise<Partial<PaperMetadata>> {
        const base = extractGenericAcademicMetadata(ctx);
        return {
            ...base,
            discipline: 'philosophy',
            publisher: base.publisher ?? 'Philosophy Documentation Center',
            sourceDatabase: 'pdcnet',
        };
    }

    public async findFullTextTargets(ctx: ExtractContext): Promise<FullTextTargets> {
        const generic = findGenericFullTextTargets(ctx);
        const { $, url } = ctx;

        const pdfHref =
            resolveHref(
                $('a[href*="pdf"], a[title*="Download PDF" i], a[href*="getpdf"]')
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
            articleRoot: ['.article-content', '#articleBody', '.document-content', 'main'],
            abstract: ['.abstract', '#abstract'],
        });
    }
}
