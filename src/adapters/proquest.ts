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
 * Adapter for ProQuest databases including Philosopher's Index
 * (e.g., https://www.proquest.com/philosophersindex/index?accountid=10371).
 */
export class ProQuestAdapter implements SiteAdapter {
    public readonly id = 'proquest';
    public readonly domains = ['proquest.com', 'search.proquest.com'];
    public readonly authStrategy = 'ezproxy' as const;
    public readonly minDelayMs = 12_000;

    public canHandle(canonicalHost: string): boolean {
        return matchesAnyDomain(canonicalHost, this.domains);
    }

    public async extractMetadata(ctx: ExtractContext): Promise<Partial<PaperMetadata>> {
        const base = extractGenericAcademicMetadata(ctx);
        const { $ } = ctx;

        const pqTitle =
            base.title ??
            $('#documentTitle, h1.documentTitle, .abstract_Text h1')
                .first()
                .text()
                .replace(/\s+/g, ' ')
                .trim();

        const pqAbstract =
            base.abstract ??
            $('#abstract_field, .abstract.truncatedAbstract, .abstractContainer')
                .first()
                .text()
                .replace(/\s+/g, ' ')
                .trim();

        return {
            ...base,
            title: pqTitle || undefined,
            abstract: pqAbstract || undefined,
            publisher: base.publisher ?? 'ProQuest',
            sourceDatabase: ctx.canonicalUrl.includes('philosophersindex')
                ? 'proquest-philosophers-index'
                : 'proquest',
        };
    }

    public async findFullTextTargets(ctx: ExtractContext): Promise<FullTextTargets> {
        const generic = findGenericFullTextTargets(ctx);
        const { $, url } = ctx;

        const pdfSelector =
            'a#downloadPDFLink, a[title*="Download PDF" i], a[href*="/docview/"][href*="pdf"]';
        const pdfHref =
            resolveHref($(pdfSelector).first().attr('href'), url) ?? generic.pdfUrl;

        const htmlHref =
            resolveHref(
                $('a#fullTextTabLink, a[href*="fulltext"]').first().attr('href'),
                url,
            ) ?? generic.htmlFullTextUrl;

        return {
            pdfUrl: pdfHref,
            htmlFullTextUrl: htmlHref,
            requiresBrowserClick: !pdfHref && $(pdfSelector).length > 0,
            pdfClickSelector: pdfSelector,
        };
    }

    public async extractHtmlBody(ctx: ExtractContext): Promise<StructuredArticleBody | null> {
        return extractStructuredHtmlArticle(ctx.html, {
            articleRoot: ['#fullTextZone', '.fulltext', '#readableContent', 'main'],
            title: ['#documentTitle', 'h1.documentTitle'],
            abstract: ['#abstract_field', '.abstract'],
            references: ['.references li', '#references li'],
        });
    }
}
