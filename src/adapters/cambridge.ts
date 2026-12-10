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

export class CambridgeCoreAdapter implements SiteAdapter {
    public readonly id = 'cambridge';
    public readonly domains = ['cambridge.org'];
    public readonly authStrategy = 'ezproxy' as const;
    public readonly minDelayMs = 10_000;

    public canHandle(canonicalHost: string): boolean {
        return matchesAnyDomain(canonicalHost, this.domains);
    }

    public async extractMetadata(ctx: ExtractContext): Promise<Partial<PaperMetadata>> {
        const base = extractGenericAcademicMetadata(ctx);
        return {
            ...base,
            publisher: base.publisher ?? 'Cambridge University Press',
            sourceDatabase: 'cambridge',
        };
    }

    public async findFullTextTargets(ctx: ExtractContext): Promise<FullTextTargets> {
        const generic = findGenericFullTextTargets(ctx);
        const { $, url } = ctx;

        const pdfHref =
            resolveHref($('a.pdf-link, a[data-pdf-url], a[href*="/core/services/aop-cambridge-core/content/view/"]').first().attr('href'), url) ??
            generic.pdfUrl;

        const htmlHref =
            resolveHref($('a[href*="/core/journals/"][href*="/article/"]').first().attr('href'), url) ??
            generic.htmlFullTextUrl;

        return {
            pdfUrl: pdfHref,
            htmlFullTextUrl: htmlHref,
            requiresBrowserClick: false,
        };
    }

    public async extractHtmlBody(ctx: ExtractContext): Promise<StructuredArticleBody | null> {
        return extractStructuredHtmlArticle(ctx.html, {
            articleRoot: ['.article-body', '.core-article-body', '#maincontent article'],
            abstract: ['.abstract', '.article-abstract'],
            footnotes: ['.fn-group li', '.footnote'],
            references: ['.ref-list li', '.references li'],
        });
    }
}
