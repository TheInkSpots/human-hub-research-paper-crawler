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

export class OxfordAcademicAdapter implements SiteAdapter {
    public readonly id = 'oxford';
    public readonly domains = ['academic.oup.com', 'oup.com'];
    public readonly authStrategy = 'ezproxy' as const;
    public readonly minDelayMs = 12_000;

    public canHandle(canonicalHost: string): boolean {
        return matchesAnyDomain(canonicalHost, this.domains);
    }

    public async extractMetadata(ctx: ExtractContext): Promise<Partial<PaperMetadata>> {
        const base = extractGenericAcademicMetadata(ctx);
        return {
            ...base,
            publisher: base.publisher ?? 'Oxford University Press',
            sourceDatabase: 'oxford',
        };
    }

    public async findFullTextTargets(ctx: ExtractContext): Promise<FullTextTargets> {
        const generic = findGenericFullTextTargets(ctx);
        const { $, url } = ctx;

        const pdfSelector = 'a.article-pdfLink, a.al-link.pdf, a[href*="/article-pdf/"]';
        const pdfHref =
            resolveHref($(pdfSelector).first().attr('href'), url) ?? generic.pdfUrl;

        return {
            pdfUrl: pdfHref,
            htmlFullTextUrl: generic.htmlFullTextUrl,
            requiresBrowserClick: !pdfHref && $(pdfSelector).length > 0,
            pdfClickSelector: pdfSelector,
        };
    }

    public async extractHtmlBody(ctx: ExtractContext): Promise<StructuredArticleBody | null> {
        return extractStructuredHtmlArticle(ctx.html, {
            articleRoot: ['.article-body', '.widget-ArticleFulltext', '.chapter-body'],
            title: ['h1.wi-article-title', 'h1.article-title-main'],
            abstract: ['section.abstract', '.abstract'],
            footnotes: ['.footnote', '.fn-group .fn'],
            references: ['.ref-list .ref', '.citation-list li'],
        });
    }
}
