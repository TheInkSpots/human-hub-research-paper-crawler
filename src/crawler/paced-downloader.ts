import type { AppConfig } from '../config.js';
import { searchOpenAlex } from '../discovery/openalex.js';
import { lookupUnpaywall } from '../discovery/unpaywall.js';
import {
    SearchQuerySchema,
    type Discipline,
    type PaperMetadata,
    type SearchSort,
} from '../schemas.js';
import type { PaperRepository } from '../storage/repository.js';
import {
    runPaperCrawl,
    type CrawlTargetInput,
    type PlannedCrawlTarget,
} from './orchestrator.js';
import type { CrawlRunStats } from './router.js';

export const PACED_INTERVAL_PRESETS_MIN = [1, 5, 10] as const;

export interface PacedDownloadOptions {
    /** Publishers to target (aliases like `cambridge,springer,oxford` or full names). */
    publishers?: string[];
    /** One or more disciplines (`archaeology`, `history`, `philosophy`, `humanities`). */
    disciplines: Discipline[];
    /** Keywords / search terms. */
    keywords: string[];
    /** Result ranking mode (`relevance` or `citations` for top-referenced papers). */
    sort?: SearchSort;
    yearFrom?: number;
    yearTo?: number;
    openAccessOnly?: boolean;
    enrichUnpaywall?: boolean;
    /** Maximum number of papers to download in this paced run (default: 5). */
    limit: number;
    /** Delay between papers in minutes (e.g., 1, 5, or 10 minutes to avoid bot detection). */
    intervalMinutes: number;
    /** Add +/- 15% human-like random jitter to the wait interval (default: true). */
    jitter?: boolean;
    dryRun?: boolean;
    signal?: AbortSignal;
    // Injectable hooks for deterministic unit tests & live progress reporting
    searchFn?: typeof searchOpenAlex;
    unpaywallFn?: typeof lookupUnpaywall;
    crawlPaperFn?: typeof runPaperCrawl;
    sleepFn?: (ms: number, signal?: AbortSignal) => Promise<boolean>;
    nowFn?: () => number;
    randomFn?: () => number;
    onProgress?: (message: string) => void;
}

export interface PerPaperTiming {
    index: number;
    paperId: string;
    title: string;
    publisher?: string;
    durationMs: number;
    waitBeforeNextMs: number;
    status: 'pdf_saved' | 'html_only' | 'paywalled' | 'error' | 'auth_expired';
}

export interface ScheduleEstimate {
    paperCount: number;
    intervalMinutes: number;
    minTotalMs: number;
    expectedTotalMs: number;
    maxTotalMs: number;
    formattedExpected: string;
    formattedRange: string;
}

export interface PacedDownloadReport {
    startedAt: string;
    finishedAt: string;
    totalDurationMs: number;
    activeDownloadMs: number;
    totalWaitMs: number;
    avgPerPaperMs: number;
    intervalMinutes: number;
    jitterEnabled: boolean;
    scheduleEstimate: ScheduleEstimate;
    discoveredCount: number;
    queuedCount: number;
    skippedAlreadyDownloaded: number;
    processed: number;
    pdfsDownloaded: number;
    htmlSaved: number;
    paywalled: number;
    errors: number;
    authExpired: boolean;
    authExpiredReason?: string;
    cancelled: boolean;
    planned: Array<{
        paper: PaperMetadata;
        plan?: PlannedCrawlTarget;
    }>;
    perPaperTimings: PerPaperTiming[];
}

/**
 * Parses an interval option like `"1"`, `"5"`, `"10"`, `"5m"`, `"10min"` into positive minutes.
 */
export function parseIntervalMinutes(raw: string | number | undefined, defaultMinutes = 1): number {
    if (raw === undefined || raw === '') return defaultMinutes;
    if (typeof raw === 'number') {
        if (!Number.isFinite(raw) || raw <= 0) {
            throw new Error(`Invalid interval "${raw}". Must be a positive number of minutes (e.g., 1, 5, 10).`);
        }
        return raw;
    }

    const cleaned = raw.trim().toLowerCase().replace(/(?:minutes?|mins?|m)$/i, '').trim();
    const parsed = Number.parseFloat(cleaned);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(
            `Invalid interval "${raw}". Use minutes such as 1, 5, or 10 (e.g., --interval 5).`,
        );
    }
    return parsed;
}

/**
 * Formats a millisecond duration into a compact human-readable string (e.g. `12m 34s`, `4.2s`, `1h 05m 10s`).
 */
export function formatDuration(ms: number): string {
    const safeMs = Math.max(0, ms);
    if (safeMs < 1_000) return `${Math.round(safeMs)}ms`;
    if (safeMs < 60_000) return `${(safeMs / 1_000).toFixed(1)}s`;

    const totalSec = Math.round(safeMs / 1_000);
    const hours = Math.floor(totalSec / 3_600);
    const minutes = Math.floor((totalSec % 3_600) / 60);
    const seconds = totalSec % 60;

    if (hours > 0) {
        return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
    }
    return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

/**
 * Computes a human-like wait delay around `intervalMinutes` with +/- `jitterRatio` variance
 * so request timestamps never appear mechanically periodic to anti-bot systems.
 */
export function computePacedDelayMs(
    intervalMinutes: number,
    options: { jitter?: boolean; jitterRatio?: number; randomFn?: () => number } = {},
): number {
    const baseMs = Math.round(intervalMinutes * 60_000);
    if (options.jitter === false) {
        return baseMs;
    }
    const jitterRatio = options.jitterRatio ?? 0.15;
    const rand = (options.randomFn ?? Math.random)();
    // Map [0, 1) -> [-jitterRatio, +jitterRatio]
    const factor = 1 + (rand * 2 - 1) * jitterRatio;
    return Math.max(1_000, Math.round(baseMs * factor));
}

/**
 * Estimates total process wall-clock time for `paperCount` papers paced at `intervalMinutes`.
 */
export function estimatePacedSchedule(
    paperCount: number,
    intervalMinutes: number,
    jitter = true,
    avgFetchMs = 10_000,
): ScheduleEstimate {
    const waits = Math.max(0, paperCount - 1);
    const activeMs = paperCount * avgFetchMs;
    const baseWaitMs = waits * intervalMinutes * 60_000;
    const minWaitMs = jitter ? Math.round(baseWaitMs * 0.85) : baseWaitMs;
    const maxWaitMs = jitter ? Math.round(baseWaitMs * 1.15) : baseWaitMs;

    const minTotalMs = activeMs + minWaitMs;
    const expectedTotalMs = activeMs + baseWaitMs;
    const maxTotalMs = activeMs + maxWaitMs;

    const formattedExpected = formatDuration(expectedTotalMs);
    const formattedRange =
        jitter && waits > 0
            ? `${formatDuration(minTotalMs)} – ${formatDuration(maxTotalMs)}`
            : formattedExpected;

    return {
        paperCount,
        intervalMinutes,
        minTotalMs,
        expectedTotalMs,
        maxTotalMs,
        formattedExpected,
        formattedRange,
    };
}

/**
 * Interruptible sleep that wakes up immediately if `AbortSignal` fires (e.g. Ctrl+C).
 * Returns `true` if the full sleep completed, or `false` if aborted early.
 */
export function interruptibleSleep(ms: number, signal?: AbortSignal): Promise<boolean> {
    if (signal?.aborted) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve(true);
        }, ms);

        const onAbort = () => {
            clearTimeout(timer);
            resolve(false);
        };

        signal?.addEventListener('abort', onAbort, { once: true });
    });
}

function formatClockTime(epochMs: number): string {
    return new Date(epochMs).toTimeString().slice(0, 8);
}

function classifyPaperResult(stats: CrawlRunStats): PerPaperTiming['status'] {
    if (stats.authExpired) return 'auth_expired';
    if (stats.pdfsDownloaded > 0) return 'pdf_saved';
    if (stats.htmlSaved > 0) return 'html_only';
    if (stats.paywalled > 0) return 'paywalled';
    return 'error';
}

/**
 * Discovers papers matching specific publishers, disciplines, and keywords, then
 * downloads them one-by-one on a configurable 1 / 5 / 10 minute anti-bot schedule
 * while tracking exact per-paper and total process timings.
 */
export async function runPacedDownload(
    config: AppConfig,
    repository: PaperRepository,
    options: PacedDownloadOptions,
): Promise<PacedDownloadReport> {
    const nowFn = options.nowFn ?? Date.now;
    const sleepFn = options.sleepFn ?? interruptibleSleep;
    const searchFn = options.searchFn ?? searchOpenAlex;
    const unpaywallFn = options.unpaywallFn ?? lookupUnpaywall;
    const crawlPaperFn = options.crawlPaperFn ?? runPaperCrawl;
    const log = options.onProgress ?? ((msg: string) => console.log(msg));
    const jitterEnabled = options.jitter ?? true;
    const enrichUnpaywall = options.enrichUnpaywall ?? true;

    const runStartedMs = nowFn();
    const startedAt = new Date(runStartedMs).toISOString();

    const query = SearchQuerySchema.parse({
        discipline: options.disciplines[0] ?? 'humanities',
        disciplines: options.disciplines,
        publishers: options.publishers && options.publishers.length > 0 ? options.publishers : undefined,
        terms: options.keywords,
        sort: options.sort ?? 'relevance',
        yearFrom: options.yearFrom,
        yearTo: options.yearTo,
        openAccessOnly: options.openAccessOnly ?? false,
        // Fetch extra candidates so already-downloaded papers can be skipped cleanly
        maxResults: Math.min(Math.max(options.limit * 3, options.limit), 100),
    });

    const pubLabel = query.publishers?.join(', ') ?? 'all publishers';
    const discLabel = options.disciplines.join(', ');
    const sortTag = query.sort === 'citations' ? ' | sort=citations' : '';
    log(
        `Discovering papers [publishers=${pubLabel} | disciplines=${discLabel} | keywords=${query.terms.join(' ')}${sortTag}]...`,
    );

    const discovered = await searchFn(query, {
        contactEmail: config.contactEmail,
        apiKey: config.openalexApiKey,
    });

    let skippedAlreadyDownloaded = 0;
    const queue: PaperMetadata[] = [];

    for (const paper of discovered) {
        if (repository.hasArtifact(paper.id, 'pdf')) {
            skippedAlreadyDownloaded += 1;
            continue;
        }
        if (queue.length < options.limit) {
            queue.push(paper);
        }
    }

    // Optional Unpaywall enrichment so legal OA PDFs use fast Tier 1 HTTP before Playwright
    if (enrichUnpaywall && !options.dryRun) {
        for (const paper of queue) {
            if (!paper.oaPdfUrl && paper.doi) {
                const upw = await unpaywallFn(paper.doi, { contactEmail: config.contactEmail });
                if (upw?.oaPdfUrl) {
                    paper.oaPdfUrl = upw.oaPdfUrl;
                    paper.pdfUrl = paper.pdfUrl ?? upw.oaPdfUrl;
                }
            }
        }
    }

    const scheduleEstimate = estimatePacedSchedule(
        queue.length,
        options.intervalMinutes,
        jitterEnabled,
    );

    const planned: Array<{ paper: PaperMetadata; plan?: PlannedCrawlTarget }> = [];
    for (const paper of queue) {
        const target: CrawlTargetInput = {
            url: paper.canonicalUrl,
            doi: paper.doi,
            discipline: paper.discipline,
            sourceDatabase: paper.sourceDatabase,
            oaPdfUrl: paper.oaPdfUrl,
            metadataSeed: paper,
        };
        const preview = await crawlPaperFn(config, repository, {
            targets: [target],
            limit: 1,
            dryRun: true,
        });
        planned.push({ paper, plan: preview.planned[0] });
    }

    if (options.dryRun || queue.length === 0) {
        const finishedMs = nowFn();
        return {
            startedAt,
            finishedAt: new Date(finishedMs).toISOString(),
            totalDurationMs: finishedMs - runStartedMs,
            activeDownloadMs: 0,
            totalWaitMs: 0,
            avgPerPaperMs: 0,
            intervalMinutes: options.intervalMinutes,
            jitterEnabled,
            scheduleEstimate,
            discoveredCount: discovered.length,
            queuedCount: queue.length,
            skippedAlreadyDownloaded,
            processed: 0,
            pdfsDownloaded: 0,
            htmlSaved: 0,
            paywalled: 0,
            errors: 0,
            authExpired: false,
            cancelled: false,
            planned,
            perPaperTimings: [],
        };
    }

    // Save discovered metadata records to catalog upfront
    for (const paper of queue) {
        repository.upsertMetadata(paper);
    }

    log(
        `\nStarting paced download of ${queue.length} paper(s) ` +
            `(interval=${options.intervalMinutes} min/paper${jitterEnabled ? ' ±15% jitter' : ''}, ` +
            `estimated total time: ${scheduleEstimate.formattedRange})...\n`,
    );

    let processed = 0;
    let pdfsDownloaded = 0;
    let htmlSaved = 0;
    let paywalled = 0;
    let errors = 0;
    let authExpired = false;
    let authExpiredReason: string | undefined;
    let cancelled = false;
    let activeDownloadMs = 0;
    let totalWaitMs = 0;
    const perPaperTimings: PerPaperTiming[] = [];

    for (let i = 0; i < queue.length; i++) {
        if (options.signal?.aborted) {
            cancelled = true;
            log('\n[Pace] Cancelled before starting next paper.');
            break;
        }

        const paper = queue[i]!;
        const paperStartMs = nowFn();
        log(
            `[${i + 1}/${queue.length}] (${formatClockTime(paperStartMs)}) Acquiring ${paper.id} — "${paper.title}" (${paper.publisher ?? 'unknown publisher'})`,
        );

        const target: CrawlTargetInput = {
            url: paper.canonicalUrl,
            doi: paper.doi,
            discipline: paper.discipline,
            sourceDatabase: paper.sourceDatabase,
            oaPdfUrl: paper.oaPdfUrl,
            metadataSeed: paper,
        };

        const { stats } = await crawlPaperFn(config, repository, {
            targets: [target],
            limit: 1,
            dryRun: false,
            resume: false,
        });

        const paperEndMs = nowFn();
        const durationMs = Math.max(0, paperEndMs - paperStartMs);
        activeDownloadMs += durationMs;

        processed += stats.processed;
        pdfsDownloaded += stats.pdfsDownloaded;
        htmlSaved += stats.htmlSaved;
        paywalled += stats.paywalled;
        errors += stats.errors;

        const status = classifyPaperResult(stats);
        const timingEntry: PerPaperTiming = {
            index: i + 1,
            paperId: paper.id,
            title: paper.title,
            publisher: paper.publisher,
            durationMs,
            waitBeforeNextMs: 0,
            status,
        };
        perPaperTimings.push(timingEntry);

        const elapsedMs = paperEndMs - runStartedMs;
        const remainingCount = queue.length - (i + 1);
        const estRemainingMs =
            remainingCount > 0
                ? remainingCount * (durationMs + options.intervalMinutes * 60_000)
                : 0;

        log(
            `[${i + 1}/${queue.length}] Done in ${formatDuration(durationMs)} ` +
                `(status=${status}, pdf=${stats.pdfsDownloaded}, html=${stats.htmlSaved}) | ` +
                `elapsed=${formatDuration(elapsedMs)}` +
                (remainingCount > 0 ? ` | est. remaining=${formatDuration(estRemainingMs)}` : ''),
        );

        if (stats.authExpired) {
            authExpired = true;
            authExpiredReason = stats.authExpiredReason;
            log(
                '\n[Pace] Stopping immediately because institutional session expired. Refresh with "pnpm run auth:login" and re-run (already downloaded papers will be skipped automatically).',
            );
            break;
        }

        // Pace before next paper (skip waiting after the final paper)
        if (i < queue.length - 1) {
            const waitMs = computePacedDelayMs(options.intervalMinutes, {
                jitter: jitterEnabled,
                randomFn: options.randomFn,
            });
            const wakeAt = nowFn() + waitMs;
            log(
                `[Pace] Waiting ${formatDuration(waitMs)} before paper ${i + 2}/${queue.length} ` +
                    `(next at ${formatClockTime(wakeAt)}) to avoid bot detection...`,
            );

            const waitStartMs = nowFn();
            const completed = await sleepFn(waitMs, options.signal);
            const actualWaitMs = Math.max(0, nowFn() - waitStartMs);
            totalWaitMs += actualWaitMs;
            timingEntry.waitBeforeNextMs = actualWaitMs;

            if (!completed) {
                cancelled = true;
                log('\n[Pace] Wait interrupted (Ctrl+C). Exiting gracefully with partial results.');
                break;
            }
        }
    }

    const finishedMs = nowFn();
    const totalDurationMs = Math.max(0, finishedMs - runStartedMs);
    const avgPerPaperMs =
        perPaperTimings.length > 0 ? Math.round(activeDownloadMs / perPaperTimings.length) : 0;

    return {
        startedAt,
        finishedAt: new Date(finishedMs).toISOString(),
        totalDurationMs,
        activeDownloadMs,
        totalWaitMs,
        avgPerPaperMs,
        intervalMinutes: options.intervalMinutes,
        jitterEnabled,
        scheduleEstimate,
        discoveredCount: discovered.length,
        queuedCount: queue.length,
        skippedAlreadyDownloaded,
        processed,
        pdfsDownloaded,
        htmlSaved,
        paywalled,
        errors,
        authExpired,
        authExpiredReason,
        cancelled,
        planned,
        perPaperTimings,
    };
}
