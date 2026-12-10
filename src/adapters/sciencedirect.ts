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

export class ScienceDirectAdapter implements SiteAdapter {
    public readonly id = 'sciencedirect';
    public readonly domains = ['sciencedirect.com'];
    // Elsevier platforms support direct institutional Shibboleth SSO (or TDM API key)
    public readonly authStrategy = 'shibboleth' as const;
    public readonly minDelayMs = 15_000;

    public canHandle(canonicalHost: string): boolean {
        return matchesAnyDomain(canonicalHost, this.domains);
    }

    public async extractMetadata(ctx: ExtractContext): Promise<Partial<PaperMetadata>> {
        const base = extractGenericAcademicMetadata(ctx);
        return {
            ...base,
            publisher: base.publisher ?? 'Elsevier',
            sourceDatabase: 'sciencedirect',
        };
    }

    public async findFullTextTargets(ctx: ExtractContext): Promise<FullTextTargets> {
        const generic = findGenericFullTextTargets(ctx);
        const { $, url } = ctx;

        const pdfSelector = 'a[aria-label*="Download PDF" i], a.link-button-primary[href*="/pdfft"]';
        const pdfHref =
            resolveHref($(pdfSelector).first().attr('href'), url) ?? generic.pdfUrl;

        return {
            pdfUrl: pdfHref,
            htmlFullTextUrl: generic.htmlFullTextUrl ?? url,
            requiresBrowserClick: !pdfHref && $(pdfSelector).length > 0,
            pdfClickSelector: pdfSelector,
        };
    }

    public async extractHtmlBody(ctx: ExtractContext): Promise<StructuredArticleBody | null> {
        return extractStructuredHtmlArticle(ctx.html, {
            articleRoot: ['#body', '.Body', 'article.col-lg-12'],
            title: ['h1 .title-text', 'h1#screen-reader-main-title'],
            abstract: ['.abstract.author', '#abstracts'],
            footnotes: ['.footnotes li', '#footnotes li'],
            references: ['.references li', 'ol.references li'],
        });
    }
}
