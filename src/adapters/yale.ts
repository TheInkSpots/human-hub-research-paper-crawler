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
 * Adapter for Yale eHRAF Archaeology & eHRAF World Cultures
 * (e.g., https://ehrafarchaeology-yale-edu.easyaccess1.lib.cuhk.edu.hk/).
 */
export class YaleEhrafAdapter implements SiteAdapter {
    public readonly id = 'yale';
    public readonly domains = ['ehrafarchaeology.yale.edu', 'ehrafworldcultures.yale.edu'];
    public readonly authStrategy = 'ezproxy' as const;
    public readonly minDelayMs = 10_000;

    public canHandle(canonicalHost: string): boolean {
        return matchesAnyDomain(canonicalHost, this.domains);
    }

    public async extractMetadata(ctx: ExtractContext): Promise<Partial<PaperMetadata>> {
        const base = extractGenericAcademicMetadata(ctx);
        const { $ } = ctx;

        const docTitle =
            base.title ??
            $('.document-title, .pub-title, h1.tradition-title, h1')
                .first()
                .text()
                .replace(/\s+/g, ' ')
                .trim();

        const authorText = $('.document-author, .pub-author').first().text().trim();
        const authors =
            base.authors && base.authors.length > 0
                ? base.authors
                : authorText
                  ? authorText
                        .split(/;| and /i)
                        .map((name) => ({ name: name.trim() }))
                        .filter((a) => a.name.length > 0)
                  : [];

        return {
            ...base,
            title: docTitle || undefined,
            authors,
            discipline: 'archaeology',
            publisher: base.publisher ?? 'Human Relations Area Files (Yale University)',
            sourceDatabase: 'ehraf-archaeology',
        };
    }

    public async findFullTextTargets(ctx: ExtractContext): Promise<FullTextTargets> {
        const generic = findGenericFullTextTargets(ctx);
        const { $, url } = ctx;

        const pdfSelector = 'a[href*=".pdf"], button[aria-label*="PDF" i], a[title*="Print" i]';
        const pdfHref =
            resolveHref($('a[href*=".pdf"], a[href*="/pdf/"]').first().attr('href'), url) ??
            generic.pdfUrl;

        return {
            pdfUrl: pdfHref,
            htmlFullTextUrl: generic.htmlFullTextUrl ?? url,
            requiresBrowserClick: false,
            pdfClickSelector: pdfSelector,
        };
    }

    public async extractHtmlBody(ctx: ExtractContext): Promise<StructuredArticleBody | null> {
        return extractStructuredHtmlArticle(ctx.html, {
            articleRoot: [
                '.document-paragraphs',
                '.ehraf-document',
                '.tradition-summary',
                '.result-paragraphs',
                'main',
            ],
            title: ['.document-title', 'h1.tradition-title', 'h1'],
            abstract: ['.tradition-abstract', '.summary-overview'],
            footnotes: ['.footnote', '.footnotes li'],
            references: ['.bibliography li', '.references li'],
        });
    }
}
