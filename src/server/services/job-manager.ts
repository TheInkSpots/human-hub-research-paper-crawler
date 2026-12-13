import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { extractCanonicalHost, isOpenRepositoryHost } from '../../auth/proxy-url.js';
import { runPaperCrawl, type CrawlTargetInput } from '../../crawler/orchestrator.js';
import {
    computePacedDelayMs,
    estimatePacedSchedule,
    formatDuration,
    interruptibleSleep,
} from '../../crawler/paced-downloader.js';
import { lookupUnpaywall } from '../../discovery/unpaywall.js';
import {
    buildPaperId,
    normalizeDoi,
    type AuthMode,
    type Discipline,
    type PaperMetadata,
} from '../../schemas.js';
import { writeFileAtomic } from '../../storage/repository.js';
import type { WebServerConfig } from '../config.js';
import type { AuthStatusService } from './auth-status.js';
import type { LibraryService } from './library-service.js';

export type JobStatus =
    | 'queued'
    | 'running'
    | 'pacing_wait'
    | 'completed'
    | 'auth_expired'
    | 'cancelled'
    | 'failed';

export type JobItemStatus =
    | 'pending'
    | 'checking_oa'
    | 'downloading'
    | 'pdf_saved'
    | 'html_only'
    | 'skipped_existing'
    | 'paywalled'
    | 'auth_expired'
    | 'cancelled'
    | 'error';

export interface DownloadJobItem {
    index: number;
    paperId: string;
    title: string;
    doi?: string;
    url: string;
    publisher?: string;
    discipline?: Discipline;
    oaPdfUrl?: string;
    metadataSeed?: PaperMetadata;
    authModeUsed?: AuthMode;
    status: JobItemStatus;
    durationMs?: number;
    message?: string;
}

export interface DownloadJobRecord {
    id: string;
    createdAt: string;
    startedAt?: string;
    finishedAt?: string;
    status: JobStatus;
    authPreference: 'auto' | 'open-access-only' | 'ezproxy' | 'shibboleth';
    intervalMinutes: number;
    jitter: boolean;
    metadataOnly: boolean;
    estimatedDuration?: string;
    currentIndex: number;
    nextWakeAt?: string;
    nextWaitMs?: number;
    summary: {
        total: number;
        completed: number;
        pdfsDownloaded: number;
        htmlSaved: number;
        skippedExisting: number;
        paywalled: number;
        errors: number;
    };
    error?: string;
    items: DownloadJobItem[];
    logs: string[];
}

export interface EnqueueDownloadInput {
    targets: Array<{
        paper?: PaperMetadata;
        url?: string;
        doi?: string;
        discipline?: Discipline;
    }>;
    authPreference?: 'auto' | 'open-access-only' | 'ezproxy' | 'shibboleth';
    intervalMinutes?: number;
    jitter?: boolean;
    metadataOnly?: boolean;
}

export interface JobManagerDeps {
    crawlPaperFn?: typeof runPaperCrawl;
    lookupUnpaywallFn?: typeof lookupUnpaywall;
    sleepFn?: (ms: number, signal?: AbortSignal) => Promise<boolean>;
}

const MAX_PERSISTED_JOBS = 50;
const MAX_LOGS_PER_JOB = 120;

export class JobManager extends EventEmitter {
    private readonly webConfig: WebServerConfig;
    private readonly library: LibraryService;
    private readonly authStatus: AuthStatusService;
    private readonly crawlPaperFn: typeof runPaperCrawl;
    private readonly lookupUnpaywallFn: typeof lookupUnpaywall;
    private readonly sleepFn: (ms: number, signal?: AbortSignal) => Promise<boolean>;

    private readonly jobs = new Map<string, DownloadJobRecord>();
    private readonly queue: string[] = [];
    private readonly controllers = new Map<string, AbortController>();
    private processing = false;

    constructor(
        webConfig: WebServerConfig,
        library: LibraryService,
        authStatus: AuthStatusService,
        deps?: JobManagerDeps,
    ) {
        super();
        this.webConfig = webConfig;
        this.library = library;
        this.authStatus = authStatus;
        this.crawlPaperFn = deps?.crawlPaperFn ?? runPaperCrawl;
        this.lookupUnpaywallFn = deps?.lookupUnpaywallFn ?? lookupUnpaywall;
        this.sleepFn = deps?.sleepFn ?? interruptibleSleep;

        this.loadPersistedJobs();
    }

    private loadPersistedJobs(): void {
        if (!existsSync(this.webConfig.jobsFilePath)) return;
        try {
            const raw = JSON.parse(readFileSync(this.webConfig.jobsFilePath, 'utf8'));
            if (!Array.isArray(raw)) return;
            for (const job of raw as DownloadJobRecord[]) {
                if (!job?.id) continue;
                // Mark any previously interrupted jobs cleanly on restart
                if (job.status === 'running' || job.status === 'queued' || job.status === 'pacing_wait') {
                    job.status = 'cancelled';
                    job.finishedAt = job.finishedAt ?? new Date().toISOString();
                    job.logs = [...(job.logs ?? []), 'Interrupted by server restart.'].slice(-MAX_LOGS_PER_JOB);
                }
                this.jobs.set(job.id, job);
            }
        } catch {
            // Start cleanly if jobs file is unreadable
        }
    }

    private persistJobs(): void {
        const list = this.listJobs().slice(0, MAX_PERSISTED_JOBS);
        try {
            writeFileAtomic(this.webConfig.jobsFilePath, JSON.stringify(list, null, 2) + '\n');
        } catch {
            // Non-fatal persistence error
        }
    }

    private pushLog(job: DownloadJobRecord, message: string): void {
        const stamp = new Date().toTimeString().slice(0, 8);
        job.logs.push(`[${stamp}] ${message}`);
        if (job.logs.length > MAX_LOGS_PER_JOB) {
            job.logs = job.logs.slice(-MAX_LOGS_PER_JOB);
        }
    }

    private emitEvent(event: string, payload: unknown): void {
        this.emit('sse', { event, data: payload });
    }

    public listJobs(): DownloadJobRecord[] {
        return Array.from(this.jobs.values()).sort((a, b) =>
            b.createdAt.localeCompare(a.createdAt),
        );
    }

    public getJob(jobId: string): DownloadJobRecord | undefined {
        return this.jobs.get(jobId);
    }

    public getActiveCount(): number {
        let count = 0;
        for (const job of this.jobs.values()) {
            if (job.status === 'queued' || job.status === 'running' || job.status === 'pacing_wait') {
                count += 1;
            }
        }
        return count;
    }

    public enqueue(input: EnqueueDownloadInput): DownloadJobRecord {
        const items: DownloadJobItem[] = [];
        for (let idx = 0; idx < input.targets.length; idx++) {
            const t = input.targets[idx]!;
            const doi = normalizeDoi(t.paper?.doi ?? t.doi);
            const url = t.paper?.canonicalUrl ?? t.url ?? (doi ? `https://doi.org/${doi}` : '');
            if (!url) continue;

            const paperId = t.paper?.id ?? buildPaperId(doi, url);
            items.push({
                index: items.length + 1,
                paperId,
                title: t.paper?.title ?? (doi ? `DOI ${doi}` : url),
                doi,
                url,
                publisher: t.paper?.publisher,
                discipline: t.paper?.discipline ?? t.discipline ?? 'humanities',
                oaPdfUrl: t.paper?.oaPdfUrl,
                metadataSeed: t.paper,
                status: 'pending',
            });
        }

        if (items.length === 0) {
            throw new Error('No valid download targets were provided.');
        }

        const intervalMinutes = items.length > 1 ? Math.max(0, input.intervalMinutes ?? 1) : 0;
        const jitter = input.jitter ?? true;
        const schedule =
            items.length > 1 && intervalMinutes > 0
                ? estimatePacedSchedule(items.length, intervalMinutes, jitter)
                : null;

        const job: DownloadJobRecord = {
            id: randomUUID(),
            createdAt: new Date().toISOString(),
            status: 'queued',
            authPreference: input.authPreference ?? 'auto',
            intervalMinutes,
            jitter,
            metadataOnly: input.metadataOnly ?? false,
            estimatedDuration: schedule?.formattedRange,
            currentIndex: 0,
            summary: {
                total: items.length,
                completed: 0,
                pdfsDownloaded: 0,
                htmlSaved: 0,
                skippedExisting: 0,
                paywalled: 0,
                errors: 0,
            },
            items,
            logs: [],
        };

        this.pushLog(
            job,
            `Queued ${items.length} paper(s) [auth=${job.authPreference}${intervalMinutes > 0 ? `, pace=${intervalMinutes}m/paper` : ''}].`,
        );

        this.jobs.set(job.id, job);
        this.queue.push(job.id);
        this.persistJobs();
        this.emitEvent('job:created', job);

        void this.pumpQueue();
        return job;
    }

    public cancelJob(jobId: string): DownloadJobRecord | null {
        const job = this.jobs.get(jobId);
        if (!job) return null;

        const controller = this.controllers.get(jobId);
        if (controller) {
            controller.abort();
        }

        if (job.status === 'queued') {
            const idx = this.queue.indexOf(jobId);
            if (idx !== -1) this.queue.splice(idx, 1);
            job.status = 'cancelled';
            job.finishedAt = new Date().toISOString();
            for (const item of job.items) {
                if (item.status === 'pending') item.status = 'cancelled';
            }
            this.pushLog(job, 'Cancelled before execution started.');
            this.persistJobs();
            this.emitEvent('job:updated', job);
        }

        return job;
    }

    public cancelAll(): void {
        for (const [id, ctrl] of this.controllers.entries()) {
            ctrl.abort();
            this.controllers.delete(id);
            const job = this.jobs.get(id);
            if (job && (job.status === 'running' || job.status === 'pacing_wait')) {
                job.status = 'cancelled';
                job.finishedAt = new Date().toISOString();
            }
        }
        this.queue.length = 0;
        this.persistJobs();
    }

    private async pumpQueue(): Promise<void> {
        if (this.processing) return;
        this.processing = true;

        try {
            while (this.queue.length > 0) {
                const nextId = this.queue.shift()!;
                const job = this.jobs.get(nextId);
                if (!job || job.status === 'cancelled') continue;

                await this.executeJob(job);
            }
        } finally {
            this.processing = false;
        }
    }

    private async resolveEffectiveAuthMode(
        item: DownloadJobItem,
        preference: DownloadJobRecord['authPreference'],
    ): Promise<{ authMode: AuthMode; blockedReason?: string }> {
        let isOpenHost = false;
        try {
            isOpenHost = isOpenRepositoryHost(extractCanonicalHost(item.url));
        } catch {
            isOpenHost = false;
        }

        const hasOa = Boolean(item.oaPdfUrl) || isOpenHost;

        if (preference === 'open-access-only') {
            return { authMode: 'open-access-only' };
        }

        if (preference === 'auto' && hasOa) {
            return { authMode: 'open-access-only' };
        }

        // Paywalled / institutional route requested
        const auth = await this.authStatus.getStatus({ refresh: false });
        if (!auth.ok) {
            return {
                authMode: preference === 'shibboleth' ? 'shibboleth' : 'ezproxy',
                blockedReason:
                    auth.reason ??
                    'CUHK institutional session is not active. Run "pnpm run auth:login" and retry.',
            };
        }

        return {
            authMode: preference === 'shibboleth' ? 'shibboleth' : 'ezproxy',
        };
    }

    private async executeJob(job: DownloadJobRecord): Promise<void> {
        const controller = new AbortController();
        this.controllers.set(job.id, controller);

        job.status = 'running';
        job.startedAt = new Date().toISOString();
        this.persistJobs();
        this.emitEvent('job:updated', job);

        try {
            for (let i = 0; i < job.items.length; i++) {
                const item = job.items[i]!;
                job.currentIndex = i + 1;

                if (controller.signal.aborted) {
                    item.status = 'cancelled';
                    job.status = 'cancelled';
                    this.pushLog(job, 'Job cancelled by user.');
                    break;
                }

                // Metadata-only mode
                if (job.metadataOnly) {
                    if (item.metadataSeed) {
                        this.library.repository.upsertMetadata(item.metadataSeed);
                        this.library.notifyUpdated();
                    }
                    item.status = 'skipped_existing';
                    item.message = 'Metadata saved to catalog.';
                    job.summary.completed += 1;
                    this.emitEvent('job:paper_done', { job, item });
                    continue;
                }

                // Skip if PDF already exists locally
                if (this.library.repository.hasArtifact(item.paperId, 'pdf')) {
                    item.status = 'skipped_existing';
                    item.message = 'Already downloaded locally.';
                    job.summary.skippedExisting += 1;
                    job.summary.completed += 1;
                    this.pushLog(job, `[${i + 1}/${job.items.length}] Skipped (already downloaded): ${item.title}`);
                    this.persistJobs();
                    this.emitEvent('job:paper_done', { job, item });
                    continue;
                }

                // Enrich OA PDF via Unpaywall if missing
                if (!item.oaPdfUrl && item.doi) {
                    item.status = 'checking_oa';
                    this.emitEvent('job:updated', job);
                    try {
                        const upw = await this.lookupUnpaywallFn(item.doi, {
                            contactEmail: this.webConfig.app.contactEmail,
                        });
                        if (upw?.oaPdfUrl) {
                            item.oaPdfUrl = upw.oaPdfUrl;
                            if (item.metadataSeed) {
                                item.metadataSeed = {
                                    ...item.metadataSeed,
                                    oaPdfUrl: upw.oaPdfUrl,
                                    pdfUrl: item.metadataSeed.pdfUrl ?? upw.oaPdfUrl,
                                };
                            }
                            this.pushLog(job, `[${i + 1}/${job.items.length}] Found free legal OA PDF via Unpaywall.`);
                        }
                    } catch {
                        // Continue without Unpaywall
                    }
                }

                const { authMode, blockedReason } = await this.resolveEffectiveAuthMode(
                    item,
                    job.authPreference,
                );
                item.authModeUsed = authMode;

                if (blockedReason) {
                    item.status = 'auth_expired';
                    item.message = blockedReason;
                    job.status = 'auth_expired';
                    job.error = blockedReason;
                    this.pushLog(job, `[${i + 1}/${job.items.length}] Halted: ${blockedReason}`);
                    this.persistJobs();
                    this.emitEvent('job:auth_expired', { job, item, reason: blockedReason });
                    return;
                }

                item.status = 'downloading';
                this.pushLog(
                    job,
                    `[${i + 1}/${job.items.length}] Downloading (${authMode}): ${item.title}`,
                );
                this.emitEvent('job:updated', job);

                if (item.metadataSeed) {
                    this.library.repository.upsertMetadata(item.metadataSeed);
                }

                const startedMs = Date.now();
                const target: CrawlTargetInput = {
                    url: item.url,
                    doi: item.doi,
                    discipline: item.discipline,
                    sourceDatabase: item.metadataSeed?.sourceDatabase,
                    oaPdfUrl: item.oaPdfUrl,
                    metadataSeed: item.metadataSeed,
                };

                const { stats } = await this.crawlPaperFn(
                    { ...this.webConfig.app, authMode },
                    this.library.repository,
                    {
                        targets: [target],
                        limit: 1,
                        dryRun: false,
                        resume: false,
                    },
                );

                item.durationMs = Math.max(0, Date.now() - startedMs);

                if (stats.authExpired) {
                    const reason =
                        stats.authExpiredReason ??
                        'CUHK institutional session expired mid-download.';
                    this.authStatus.markExpired(reason);
                    item.status = 'auth_expired';
                    item.message = reason;
                    job.status = 'auth_expired';
                    job.error = reason;
                    this.pushLog(job, `[${i + 1}/${job.items.length}] Session expired: ${reason}`);
                    this.persistJobs();
                    this.emitEvent('job:auth_expired', { job, item, reason });
                    return;
                }

                if (stats.pdfsDownloaded > 0) {
                    item.status = 'pdf_saved';
                    item.message = `Saved PDF in ${formatDuration(item.durationMs)}`;
                    job.summary.pdfsDownloaded += 1;
                } else if (stats.htmlSaved > 0) {
                    item.status = 'html_only';
                    item.message = `Saved HTML/Markdown in ${formatDuration(item.durationMs)}`;
                    job.summary.htmlSaved += 1;
                } else if (stats.paywalled > 0) {
                    item.status = 'paywalled';
                    item.message = 'Article paywalled — no accessible PDF found.';
                    job.summary.paywalled += 1;
                } else {
                    item.status = 'error';
                    item.message = 'Failed to acquire PDF or HTML full text.';
                    job.summary.errors += 1;
                }

                job.summary.completed += 1;
                this.pushLog(
                    job,
                    `[${i + 1}/${job.items.length}] ${item.status} (${formatDuration(item.durationMs)}) — ${item.title}`,
                );

                // Refresh catalog in case artifacts were recorded
                this.library.notifyUpdated();
                this.persistJobs();
                this.emitEvent('job:paper_done', { job, item });
                this.emitEvent('library:updated', { paperId: item.paperId });

                // Pacing wait before next paper if multi-paper batch & intervalMinutes > 0
                if (i < job.items.length - 1 && job.intervalMinutes > 0) {
                    const waitMs = computePacedDelayMs(job.intervalMinutes, {
                        jitter: job.jitter,
                    });
                    const wakeAt = new Date(Date.now() + waitMs).toISOString();
                    job.status = 'pacing_wait';
                    job.nextWaitMs = waitMs;
                    job.nextWakeAt = wakeAt;
                    this.pushLog(
                        job,
                        `Anti-bot pacing: waiting ${formatDuration(waitMs)} before paper ${i + 2}/${job.items.length}...`,
                    );
                    this.persistJobs();
                    this.emitEvent('job:pacing_wait', { job, waitMs, wakeAt });

                    const completedSleep = await this.sleepFn(waitMs, controller.signal);
                    job.nextWaitMs = undefined;
                    job.nextWakeAt = undefined;

                    if (!completedSleep) {
                        job.status = 'cancelled';
                        this.pushLog(job, 'Pacing wait interrupted by user cancellation.');
                        for (let rest = i + 1; rest < job.items.length; rest++) {
                            job.items[rest]!.status = 'cancelled';
                        }
                        break;
                    }
                    job.status = 'running';
                }
            }

            if (job.status === 'running') {
                job.status = 'completed';
            }
            job.finishedAt = new Date().toISOString();
            this.pushLog(
                job,
                `Finished (${job.status}): pdfs=${job.summary.pdfsDownloaded}, html=${job.summary.htmlSaved}, skipped=${job.summary.skippedExisting}, errors=${job.summary.errors}.`,
            );
            this.persistJobs();
            this.emitEvent('job:completed', job);
        } catch (err) {
            job.status = 'failed';
            job.error = err instanceof Error ? err.message : String(err);
            job.finishedAt = new Date().toISOString();
            this.pushLog(job, `Job error: ${job.error}`);
            this.persistJobs();
            this.emitEvent('job:failed', job);
        } finally {
            this.controllers.delete(job.id);
        }
    }
}
