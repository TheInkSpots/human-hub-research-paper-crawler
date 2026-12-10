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

export class ProjectMuseAdapter implements SiteAdapter {
    public readonly id = 'muse';
    public readonly domains = ['muse.jhu.edu'];
    public readonly authStrategy = 'ezproxy' as const;
    public readonly minDelayMs = 10_000;

    public canHandle(canonicalHost: string): boolean {
        return matchesAnyDomain(canonicalHost, this.domains);
    }

    public async extractMetadata(ctx: ExtractContext): Promise<Partial<PaperMetadata>> {
        const base = extractGenericAcademicMetadata(ctx);
        return {
            ...base,
            publisher: base.publisher ?? 'Project MUSE',
            sourceDatabase: 'muse',
        };
    }

    public async findFullTextTargets(ctx: ExtractContext): Promise<FullTextTargets> {
        const generic = findGenericFullTextTargets(ctx);
        const { $, url } = ctx;

        const pdfHref =
            resolveHref(
                $('a[href*="/pdf"], a[href*="/pub/"][href$=".pdf"], a.download-pdf')
                    .first()
                    .attr('href'),
                url,
            ) ?? generic.pdfUrl;

        return {
            pdfUrl: pdfHref,
            htmlFullTextUrl: generic.htmlFullTextUrl ?? url,
            requiresBrowserClick: false,
        };
    }

    public async extractHtmlBody(ctx: ExtractContext): Promise<StructuredArticleBody | null> {
        return extractStructuredHtmlArticle(ctx.html, {
            articleRoot: ['#article_content', '.article_body', '.chapter_body', '#body'],
            abstract: ['.abstract', '#abstract'],
            footnotes: ['.endnotes li', '.footnotes li', '.fn'],
            references: ['.references li', '.ref-list li'],
        });
    }
}
