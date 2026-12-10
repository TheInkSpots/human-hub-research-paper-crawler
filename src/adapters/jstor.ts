import type { Page } from 'playwright';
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

export class JstorAdapter implements SiteAdapter {
    public readonly id = 'jstor';
    public readonly domains = ['jstor.org'];
    public readonly authStrategy = 'ezproxy' as const;
    // JSTOR enforces strict anti-scraping thresholds; keep cadence conservative
    public readonly minDelayMs = 15_000;

    public canHandle(canonicalHost: string): boolean {
        return matchesAnyDomain(canonicalHost, this.domains);
    }

    public async extractMetadata(ctx: ExtractContext): Promise<Partial<PaperMetadata>> {
        const base = extractGenericAcademicMetadata(ctx);
        return {
            ...base,
            publisher: base.publisher ?? 'JSTOR',
            sourceDatabase: 'jstor',
        };
    }

    public async findFullTextTargets(ctx: ExtractContext): Promise<FullTextTargets> {
        const generic = findGenericFullTextTargets(ctx);
        const { $, url } = ctx;

        const pdfSelector =
            'a[data-qa="download-pdf"], button[data-qa="download-pdf"], a[href*="/stable/pdf/"]';
        const pdfHref =
            resolveHref($(pdfSelector).first().attr('href'), url) ?? generic.pdfUrl;

        return {
            pdfUrl: pdfHref,
            htmlFullTextUrl: generic.htmlFullTextUrl,
            requiresBrowserClick: true,
            pdfClickSelector: pdfSelector,
        };
    }

    /**
     * Accepts JSTOR's Terms & Conditions modal if presented before PDF download.
     */
    public async prepareDownload(page: Page): Promise<void> {
        const acceptBtn = page
            .locator('button:has-text("Accept and proceed"), button[data-qa="accept-terms"]')
            .first();
        if (await acceptBtn.isVisible({ timeout: 2_000 }).catch(() => false)) {
            await acceptBtn.click();
            await page.waitForTimeout(1_000);
        }
    }

    public async extractHtmlBody(ctx: ExtractContext): Promise<StructuredArticleBody | null> {
        return extractStructuredHtmlArticle(ctx.html, {
            articleRoot: ['.article-body', '.ocr-text', 'main'],
        });
    }
}
