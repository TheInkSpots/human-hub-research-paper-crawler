import { join } from 'node:path';
import * as cheerio from 'cheerio';
import { createPlaywrightRouter, type PlaywrightCrawlingContext } from 'crawlee';
import { AdapterRegistry } from '../adapters/registry.js';
import { extractCanonicalHost, fromCuhkEasyAccessUrl, normalizeCanonicalUrl } from '../auth/proxy-url.js';
import { AuthExpiredError, detectAuthState } from '../auth/session-guard.js';
import type { AppConfig } from '../config.js';
import { renderArticleToMarkdown } from '../extractors/html-article.js';
import { extractPdfTextFromFile } from '../extractors/pdf-text.js';
import {
    buildPaperId,
    CrawlUserDataSchema,
    normalizeDoi,
    PaperMetadataSchema,
    type PaperMetadata,
} from '../schemas.js';
import type { PaperRepository } from '../storage/repository.js';
import { downloadPdfViaPlaywright } from './pdf-downloader.js';
import type { DomainRateLimiter } from './rate-limiter.js';

export interface CrawlRunStats {
    processed: number;
    pdfsDownloaded: number;
    htmlSaved: number;
    skippedExisting: number;
    paywalled: number;
    errors: number;
    authExpired: boolean;
    authExpiredReason?: string;
}

export interface AcademicRouterDeps {
    config: AppConfig;
    registry: AdapterRegistry;
    repository: PaperRepository;
    rateLimiter: DomainRateLimiter;
    stats: CrawlRunStats;
    extractPdfText: boolean;
    onAuthExpired?: (reason?: string) => void | Promise<void>;
}

type GuardContext = Pick<PlaywrightCrawlingContext, 'page' | 'response' | 'request' | 'log'>;

export function createAcademicRouter(deps: AcademicRouterDeps) {
    const router = createPlaywrightRouter({
        ARTICLE_PAGE: CrawlUserDataSchema,
        HTML_FULLTEXT: CrawlUserDataSchema,
        PDF_ACQUIRE: CrawlUserDataSchema,
        DISCOVERY_PAGE: CrawlUserDataSchema,
    });

    async function handleAuthAndRateGuards(
        ctx: GuardContext,
        canonicalHost: string,
        html: string,
        hasFullTextLink: boolean,
    ): Promise<void> {
        const statusCode = ctx.response?.status();
        const health = detectAuthState({
            finalUrl: ctx.page.url(),
            statusCode,
            html,
            authMode: deps.config.authMode,
            hasFullTextLink,
        });

        if (health.status === 'auth_expired') {
            deps.stats.authExpired = true;
            deps.stats.authExpiredReason = health.reason;
            ctx.log.error(
                `Institutional session expired (${health.reason}). Stopping crawl gracefully so queue can be resumed after "pnpm run auth:login".`,
            );
            if (deps.onAuthExpired) {
                await deps.onAuthExpired(health.reason);
            }
            throw new AuthExpiredError(ctx.request.url, health.reason ?? 'Session expired');
        }

        if (health.status === 'rate_limited' || health.status === 'captcha_challenge') {
            const retryAfter = ctx.response?.headers()['retry-after'];
            const tripped = deps.rateLimiter.recordBlock(canonicalHost, retryAfter);
            ctx.log.warning(
                `Blocked on ${canonicalHost} (${health.status}: ${health.reason}). Circuit breaker tripped=${tripped}`,
            );
            throw new Error(`Blocked on ${canonicalHost}: ${health.reason}`);
        }

        if (health.status === 'paywalled') {
            deps.stats.paywalled += 1;
            ctx.log.warning(
                `Paywall detected on ${ctx.page.url()} (${health.reason}). Saving metadata only.`,
            );
        } else {
            deps.rateLimiter.recordSuccess(canonicalHost);
        }
    }

    router.addHandler('ARTICLE_PAGE', async (ctx) => {
        const { request, page, log } = ctx;
        const userData = request.userData;
        const currentUrl = page.url();
        const canonicalUrl = normalizeCanonicalUrl(
            userData.canonicalUrl ?? fromCuhkEasyAccessUrl(currentUrl),
        );
        const canonicalHost = extractCanonicalHost(canonicalUrl);
        const adapter =
            (userData.adapterId ? deps.registry.getById(userData.adapterId) : undefined) ??
            deps.registry.resolve(canonicalUrl);

        log.info(`[${adapter.id}] Processing article page: ${canonicalUrl}`);

        const html = await page.content();
        const $ = cheerio.load(html);
        const extractCtx = { url: currentUrl, canonicalUrl, html, $ };

        const targets = await adapter.findFullTextTargets(extractCtx);
        await handleAuthAndRateGuards(
            ctx,
            canonicalHost,
            html,
            Boolean(targets.pdfUrl || targets.pdfClickSelector),
        );

        const extracted = await adapter.extractMetadata(extractCtx);
        const seed = userData.metadataSeed;
        const doi = normalizeDoi(extracted.doi ?? userData.doi ?? seed?.doi);
        const paperId = userData.paperId ?? buildPaperId(doi, canonicalUrl);
        const title = extracted.title ?? seed?.title ?? $('title').text().trim() ?? canonicalUrl;

        const metadata: PaperMetadata = PaperMetadataSchema.parse({
            ...seed,
            ...extracted,
            id: paperId,
            doi,
            title,
            authors:
                extracted.authors && extracted.authors.length > 0
                    ? extracted.authors
                    : (seed?.authors ?? []),
            keywords: Array.from(
                new Set([...(seed?.keywords ?? []), ...(extracted.keywords ?? [])]),
            ),
            referencedDois: seed?.referencedDois ?? extracted.referencedDois ?? [],
            discipline: userData.discipline ?? extracted.discipline ?? seed?.discipline,
            canonicalUrl,
            sourceDatabase: extracted.sourceDatabase ?? userData.sourceDatabase ?? adapter.id,
            pdfUrl: targets.pdfUrl ?? extracted.pdfUrl ?? seed?.pdfUrl,
            htmlFullTextUrl: targets.htmlFullTextUrl ?? extracted.htmlFullTextUrl,
            scrapedAt: new Date().toISOString(),
        });

        deps.repository.upsertMetadata(metadata);
        deps.stats.processed += 1;

        // 1. Extract and save HTML full text if present on this page
        if (adapter.extractHtmlBody) {
            const structured = await adapter.extractHtmlBody(extractCtx);
            if (structured && structured.sections.length > 0) {
                const markdown = renderArticleToMarkdown(structured);
                const savedHtml = deps.repository.saveHtmlSnapshot(metadata, html, markdown);
                deps.repository.recordArtifact(paperId, {
                    paperId,
                    format: 'html',
                    filePath: savedHtml.htmlPath,
                    sha256: savedHtml.sha256,
                    byteSize: savedHtml.byteSize,
                    needsOcr: false,
                    markdownPath: savedHtml.markdownPath,
                    downloadedAt: new Date().toISOString(),
                    authModeUsed: deps.config.authMode,
                });
                deps.stats.htmlSaved += 1;
                log.info(`[${adapter.id}] Saved HTML & Markdown full text for ${paperId}`);
            }
        }

        // 2. Download PDF if available and not already stored
        if (!deps.repository.hasArtifact(paperId, 'pdf') && (targets.pdfUrl || targets.pdfClickSelector)) {
            const pdfOutputPath = join(deps.repository.getPaperDir(metadata), 'paper.pdf');
            try {
                const dl = await downloadPdfViaPlaywright(
                    page,
                    {
                        pdfUrl: targets.pdfUrl,
                        clickSelector: targets.pdfClickSelector,
                        preferBrowserClick: targets.requiresBrowserClick,
                        prepareDownload: adapter.prepareDownload
                            ? (p) => adapter.prepareDownload!(p)
                            : undefined,
                    },
                    pdfOutputPath,
                );

                let pageCount: number | undefined;
                let needsOcr = false;
                let extractedTextPath: string | undefined;

                if (deps.extractPdfText) {
                    try {
                        const pdfText = await extractPdfTextFromFile(dl.filePath);
                        pageCount = pdfText.pageCount;
                        needsOcr = pdfText.needsOcr;
                        if (pdfText.text.length > 0) {
                            extractedTextPath = deps.repository.saveExtractedPdfText(
                                metadata,
                                pdfText.text,
                            );
                        }
                    } catch (err) {
                        log.warning(
                            `PDF text extraction failed for ${paperId}: ${(err as Error).message}`,
                        );
                    }
                }

                deps.repository.recordArtifact(paperId, {
                    paperId,
                    format: 'pdf',
                    filePath: dl.filePath,
                    sha256: dl.sha256,
                    byteSize: dl.byteSize,
                    pageCount,
                    needsOcr,
                    extractedTextPath,
                    downloadedAt: new Date().toISOString(),
                    authModeUsed: deps.config.authMode,
                });
                deps.stats.pdfsDownloaded += 1;
                log.info(
                    `[${adapter.id}] Saved PDF (${dl.method}, ${dl.byteSize} bytes, needsOcr=${needsOcr}) for ${paperId}`,
                );
            } catch (err) {
                log.warning(
                    `[${adapter.id}] Could not download PDF for ${paperId}: ${(err as Error).message}`,
                );
            }
        }
    });

    router.addHandler('HTML_FULLTEXT', async (ctx) => {
        const { request, page, log } = ctx;
        const userData = request.userData;
        const canonicalUrl = normalizeCanonicalUrl(
            userData.canonicalUrl ?? fromCuhkEasyAccessUrl(page.url()),
        );
        const canonicalHost = extractCanonicalHost(canonicalUrl);
        const adapter = deps.registry.resolve(canonicalUrl);
        const html = await page.content();

        await handleAuthAndRateGuards(ctx, canonicalHost, html, true);

        const paperId = userData.paperId ?? buildPaperId(userData.doi, canonicalUrl);
        const entry = deps.repository.getEntry(paperId);
        if (!entry || !adapter.extractHtmlBody) return;

        const $ = cheerio.load(html);
        const structured = await adapter.extractHtmlBody({
            url: page.url(),
            canonicalUrl,
            html,
            $,
        });
        if (!structured) return;

        const markdown = renderArticleToMarkdown(structured);
        const saved = deps.repository.saveHtmlSnapshot(entry.metadata, html, markdown);
        deps.repository.recordArtifact(paperId, {
            paperId,
            format: 'html',
            filePath: saved.htmlPath,
            sha256: saved.sha256,
            byteSize: saved.byteSize,
            needsOcr: false,
            markdownPath: saved.markdownPath,
            downloadedAt: new Date().toISOString(),
            authModeUsed: deps.config.authMode,
        });
        deps.stats.htmlSaved += 1;
        log.info(`[${adapter.id}] Saved dedicated HTML full text for ${paperId}`);
    });

    router.addDefaultHandler(async (ctx) => {
        ctx.log.warning(`Unhandled request label "${ctx.request.label ?? 'default'}" for ${ctx.request.url}`);
    });

    return router;
}
