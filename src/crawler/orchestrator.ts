import { join } from 'node:path';
import { Configuration, PlaywrightCrawler } from 'crawlee';
import { defaultAdapterRegistry, type AdapterRegistry } from '../adapters/registry.js';
import { applyStorageStateToContext, loadStorageState } from '../auth/bootstrap.js';
import {
    ensureProquestAccountId,
    extractCanonicalHost,
    isOpenRepositoryHost,
    normalizeCanonicalUrl,
    toCuhkEasyAccessUrl,
} from '../auth/proxy-url.js';
import { AuthExpiredError } from '../auth/session-guard.js';
import type { AppConfig } from '../config.js';
import { extractPdfTextFromFile } from '../extractors/pdf-text.js';
import {
    buildPaperId,
    normalizeDoi,
    PaperMetadataSchema,
    type CrawlUserData,
    type Discipline,
    type PaperMetadata,
} from '../schemas.js';
import type { PaperRepository } from '../storage/repository.js';
import { downloadPdfDirectHttp } from './pdf-downloader.js';
import { DomainRateLimiter } from './rate-limiter.js';
import { createAcademicRouter, type CrawlRunStats } from './router.js';

export interface CrawlTargetInput {
    url: string;
    doi?: string;
    discipline?: Discipline;
    sourceDatabase?: string;
    oaPdfUrl?: string;
    metadataSeed?: Partial<PaperMetadata>;
}

export interface OrchestratorRunOptions {
    targets: CrawlTargetInput[];
    limit?: number;
    resume?: boolean;
    dryRun?: boolean;
    extractPdfText?: boolean;
    resolveRedirects?: boolean;
    registry?: AdapterRegistry;
}

export interface PlannedCrawlTarget {
    paperId: string;
    canonicalUrl: string;
    outboundUrl: string;
    adapterId: string;
    tier: 'tier1_oa_http' | 'tier3_playwright';
    skipReason?: string;
}

const REDIRECTOR_HOSTS = new Set(['doi.org', 'dx.doi.org', 'hdl.handle.net']);

function isNetworkTransportError(err: unknown): boolean {
    const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
    const causeMsg =
        err instanceof Error && err.cause instanceof Error
            ? err.cause.message.toLowerCase()
            : '';
    const combined = `${msg} ${causeMsg}`;
    return (
        combined.includes('fetch failed') ||
        combined.includes('econnreset') ||
        combined.includes('econnrefused') ||
        combined.includes('enotfound') ||
        combined.includes('etimedout') ||
        combined.includes('socket hang up') ||
        combined.includes('und_err_') ||
        combined.includes('err_empty_response') ||
        combined.includes('aborted')
    );
}

/**
 * Resolves `doi.org` or `hdl.handle.net` redirectors to their first real publisher landing URL
 * using `redirect: 'manual'` so we do NOT trigger unauthenticated publisher bounce redirects
 * (e.g., PDCNet `/collection-anonymous/search` or Springer `?error=cookies_not_supported`).
 */
export async function resolveRedirectorUrl(
    urlString: string,
    fetchImpl: typeof fetch = fetch,
): Promise<string> {
    let current = urlString;
    for (let hop = 0; hop < 4; hop++) {
        let parsed: URL;
        try {
            parsed = new URL(current);
        } catch {
            return current;
        }
        if (!REDIRECTOR_HOSTS.has(parsed.hostname.toLowerCase())) {
            return current;
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8_000);
        try {
            const res = await fetchImpl(current, {
                method: 'HEAD',
                redirect: 'manual',
                signal: controller.signal,
                headers: { 'User-Agent': 'human-hub-research-paper/1.0' },
            });
            const location = res.headers.get('location');
            if (location && res.status >= 300 && res.status < 400) {
                current = new URL(location, current).toString();
                continue;
            }
            return current;
        } catch {
            return current;
        } finally {
            clearTimeout(timer);
        }
    }
    return current;
}

/**
 * Resolves outbound navigation URL based on the active AuthMode and target adapter.
 */
export function buildOutboundUrl(
    canonicalUrl: string,
    adapterAuthStrategy: string,
    config: AppConfig,
): string {
    const withProquest = ensureProquestAccountId(canonicalUrl, config.proquestAccountId);
    const host = extractCanonicalHost(withProquest);
    if (
        config.authMode === 'ezproxy' &&
        adapterAuthStrategy === 'ezproxy' &&
        !isOpenRepositoryHost(host)
    ) {
        return toCuhkEasyAccessUrl(withProquest, config.cuhkProxyPrefix);
    }
    return withProquest;
}

/**
 * Coordinates Tier 1 (direct OA HTTP) and Tier 3 (Crawlee PlaywrightCrawler) execution
 * with canonical DOI deduplication, per-domain politeness, hard run caps, and resumability.
 */
export async function runPaperCrawl(
    config: AppConfig,
    repository: PaperRepository,
    options: OrchestratorRunOptions,
): Promise<{ planned: PlannedCrawlTarget[]; stats: CrawlRunStats }> {
    const registry = options.registry ?? defaultAdapterRegistry;
    const limit = Math.max(1, options.limit ?? config.defaultLimit);
    const extractPdfText = options.extractPdfText ?? true;
    const shouldResolveRedirects = options.resolveRedirects ?? !options.dryRun;

    const stats: CrawlRunStats = {
        processed: 0,
        pdfsDownloaded: 0,
        htmlSaved: 0,
        skippedExisting: 0,
        paywalled: 0,
        errors: 0,
        authExpired: false,
    };

    const planned: PlannedCrawlTarget[] = [];
    const seenIds = new Set<string>();
    const tier1Tasks: Array<{ target: CrawlTargetInput; paperId: string; canonicalUrl: string }> =
        [];
    const tier3Requests: Array<{
        url: string;
        uniqueKey: string;
        label: 'ARTICLE_PAGE';
        userData: CrawlUserData;
    }> = [];

    for (const target of options.targets) {
        if (tier1Tasks.length + tier3Requests.length >= limit) break;

        const resolvedRawUrl = shouldResolveRedirects
            ? await resolveRedirectorUrl(target.url)
            : target.url;
        const canonicalUrl = normalizeCanonicalUrl(resolvedRawUrl);
        const doi = normalizeDoi(target.doi ?? target.metadataSeed?.doi);
        // Preserve existing non-DOI catalog ID when resolving handle redirects to avoid duplicates
        const paperId = doi
            ? buildPaperId(doi, canonicalUrl)
            : (target.metadataSeed?.id ?? buildPaperId(undefined, canonicalUrl));

        if (seenIds.has(paperId)) continue;
        seenIds.add(paperId);

        const adapter = registry.resolve(canonicalUrl);
        const outboundUrl = buildOutboundUrl(canonicalUrl, adapter.authStrategy, config);

        if (repository.hasArtifact(paperId, 'pdf')) {
            stats.skippedExisting += 1;
            planned.push({
                paperId,
                canonicalUrl,
                outboundUrl,
                adapterId: adapter.id,
                tier: target.oaPdfUrl ? 'tier1_oa_http' : 'tier3_playwright',
                skipReason: 'already_downloaded',
            });
            continue;
        }

        // Prefer Tier 1 direct HTTP download whenever a legal OA PDF URL is already known
        if (target.oaPdfUrl) {
            planned.push({
                paperId,
                canonicalUrl,
                outboundUrl: target.oaPdfUrl,
                adapterId: adapter.id,
                tier: 'tier1_oa_http',
            });
            tier1Tasks.push({ target, paperId, canonicalUrl });
            continue;
        }

        planned.push({
            paperId,
            canonicalUrl,
            outboundUrl,
            adapterId: adapter.id,
            tier: 'tier3_playwright',
        });

        tier3Requests.push({
            url: outboundUrl,
            uniqueKey: paperId,
            label: 'ARTICLE_PAGE',
            userData: {
                stage: 'ARTICLE_PAGE',
                adapterId: adapter.id,
                doi,
                paperId,
                canonicalUrl,
                sourceDatabase: target.sourceDatabase ?? adapter.id,
                discipline: target.discipline,
                retryAuthCount: 0,
                metadataSeed: target.metadataSeed,
            },
        });
    }

    if (options.dryRun) {
        return { planned, stats };
    }

    // --- Stage A: Execute Tier 1 direct OA HTTP downloads (fast, zero browser overhead) ---
    const rateLimiter = new DomainRateLimiter({ defaultMinDelayMs: config.minDomainDelayMs });

    for (const item of tier1Tasks) {
        const oaPdfUrl = item.target.oaPdfUrl!;
        const host = extractCanonicalHost(oaPdfUrl);
        await rateLimiter.acquire(host, 1_500);

        const meta: PaperMetadata = PaperMetadataSchema.parse({
            ...item.target.metadataSeed,
            id: item.paperId,
            doi: normalizeDoi(item.target.doi ?? item.target.metadataSeed?.doi),
            title: item.target.metadataSeed?.title ?? item.canonicalUrl,
            authors: item.target.metadataSeed?.authors ?? [],
            keywords: item.target.metadataSeed?.keywords ?? [],
            referencedDois: item.target.metadataSeed?.referencedDois ?? [],
            discipline: item.target.discipline ?? item.target.metadataSeed?.discipline,
            canonicalUrl: item.canonicalUrl,
            sourceDatabase: item.target.sourceDatabase ?? 'open-access',
            oaPdfUrl,
            pdfUrl: oaPdfUrl,
            scrapedAt: new Date().toISOString(),
        });

        repository.upsertMetadata(meta);
        stats.processed += 1;

        try {
            const pdfOutputPath = join(repository.getPaperDir(meta), 'paper.pdf');
            const dl = await downloadPdfDirectHttp(oaPdfUrl, pdfOutputPath);

            let pageCount: number | undefined;
            let needsOcr = false;
            let extractedTextPath: string | undefined;

            if (extractPdfText) {
                try {
                    const pdfText = await extractPdfTextFromFile(dl.filePath);
                    pageCount = pdfText.pageCount;
                    needsOcr = pdfText.needsOcr;
                    if (pdfText.text.length > 0) {
                        extractedTextPath = repository.saveExtractedPdfText(meta, pdfText.text);
                    }
                } catch {
                    // Non-fatal: PDF itself was already downloaded and verified
                }
            }

            repository.recordArtifact(item.paperId, {
                paperId: item.paperId,
                format: 'pdf',
                filePath: dl.filePath,
                sha256: dl.sha256,
                byteSize: dl.byteSize,
                pageCount,
                needsOcr,
                extractedTextPath,
                downloadedAt: new Date().toISOString(),
                authModeUsed: 'open-access-only',
            });
            stats.pdfsDownloaded += 1;
        } catch (err) {
            const adapter = registry.resolve(item.canonicalUrl);
            const outboundUrl = buildOutboundUrl(item.canonicalUrl, adapter.authStrategy, config);
            const sameUnreachableHost =
                extractCanonicalHost(outboundUrl) === host && isNetworkTransportError(err);
            const rawPdfUrlFallback =
                outboundUrl === oaPdfUrl || /\.pdf(?:$|\?)/i.test(outboundUrl);

            // Don't spin up Playwright to call page.goto() on a raw .pdf URL or an unreachable host
            // that already dropped the TCP connection (prevents noisy net::ERR_EMPTY_RESPONSE retries).
            if (sameUnreachableHost || (rawPdfUrlFallback && isNetworkTransportError(err))) {
                stats.errors += 1;
                console.warn(
                    `[Tier 1] Unreachable OA host (${host}) for ${item.paperId}: ${(err as Error).message} — skipping browser fallback.`,
                );
                continue;
            }

            // Otherwise (e.g. HTTP 403/Cloudflare/HTML interstitial on a separate landing page),
            // escalate cleanly to Tier 3 Playwright.
            console.warn(
                `[Tier 1 -> Tier 3] Direct OA PDF fetch failed for ${item.paperId}: ${(err as Error).message}`,
            );
            tier3Requests.push({
                url: outboundUrl,
                uniqueKey: item.paperId,
                label: 'ARTICLE_PAGE',
                userData: {
                    stage: 'ARTICLE_PAGE',
                    adapterId: adapter.id,
                    doi: meta.doi,
                    paperId: item.paperId,
                    canonicalUrl: item.canonicalUrl,
                    sourceDatabase: meta.sourceDatabase,
                    discipline: meta.discipline,
                    retryAuthCount: 0,
                    metadataSeed: meta,
                },
            });
        }
    }

    if (tier3Requests.length === 0) {
        return { planned, stats };
    }

    // --- Stage B: Execute Tier 3 Crawlee PlaywrightCrawler ---
    const storedState =
        config.authMode === 'ezproxy' || config.authMode === 'shibboleth'
            ? loadStorageState(config.authStatePath)
            : null;

    if (
        (config.authMode === 'ezproxy' || config.authMode === 'shibboleth') &&
        !storedState
    ) {
        console.warn(
            `Warning: AUTH_MODE=${config.authMode} but no saved session found at ${config.authStatePath}. Run "pnpm run auth:login" for institutional access.`,
        );
    }

    process.env.CRAWLEE_STORAGE_DIR = config.storageDir;
    const crawleeConfig = new Configuration({
        purgeOnStart: !options.resume,
    });

    let stopCrawler: ((reason?: string) => void) | undefined;

    const router = createAcademicRouter({
        config,
        registry,
        repository,
        rateLimiter,
        stats,
        extractPdfText,
        onAuthExpired: (reason) => {
            stopCrawler?.(reason ?? 'Institutional session expired');
        },
    });

    const crawler = new PlaywrightCrawler({
        configuration: crawleeConfig,
        requestHandler: router,
        maxConcurrency: config.maxConcurrency,
        maxRequestRetries: 1,
        navigationTimeoutSecs: 45,
        requestHandlerTimeoutSecs: 90,
        // Let our router's handleAuthAndRateGuards inspect 401/403/429 pages
        // (Cloudflare, paywalls, CUHK SSO) instead of Crawlee retiring sessions prematurely.
        blockedStatusCodes: [],
        launchContext: {
            launchOptions: {
                headless: config.headless,
                acceptDownloads: true,
            },
        },
        preNavigationHooks: [
            async ({ page, request }) => {
                // Inject saved CUHK EZproxy / Shibboleth cookies into context once
                if (storedState) {
                    await applyStorageStateToContext(page.context(), storedState);
                }

                // Enforce per-domain politeness delay & circuit breaker
                const targetUrl =
                    (request.userData?.canonicalUrl as string | undefined) ?? request.url;
                const canonicalHost = extractCanonicalHost(targetUrl);
                const adapter = registry.resolve(targetUrl);
                await rateLimiter.acquire(canonicalHost, adapter.minDelayMs);

                // Block heavy media/fonts while preserving JS, XHR, and PDF streams
                await page.route('**/*', (route) => {
                    const type = route.request().resourceType();
                    if (type === 'image' || type === 'media' || type === 'font') {
                        return route.abort();
                    }
                    return route.continue();
                });
            },
        ],
        failedRequestHandler({ request, log }, error) {
            if (error instanceof AuthExpiredError) {
                log.warning(`Paused request due to expired auth: ${request.url}`);
                return;
            }
            stats.errors += 1;
            log.error(`Request permanently failed (${request.url}): ${error.message}`);
        },
    });
    stopCrawler = (reason) => crawler.stop(reason);

    await crawler.addRequests(tier3Requests);
    await crawler.run();

    return { planned, stats };
}
