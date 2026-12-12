import {
    AlertTriangle,
    BookOpen,
    ChevronDown,
    ChevronUp,
    Clock,
    Loader2,
    Square,
    Terminal,
    X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DownloadJob } from '../api/types';
import { JobStatusBadge } from './StatusBadge';

function useCountdown(targetIso?: string): string | null {
    const [remainingMs, setRemainingMs] = useState<number>(0);

    useEffect(() => {
        if (!targetIso) {
            setRemainingMs(0);
            return;
        }
        const update = () => {
            const diff = Math.max(0, new Date(targetIso).getTime() - Date.now());
            setRemainingMs(diff);
        };
        update();
        const timer = setInterval(update, 1000);
        return () => clearInterval(timer);
    }, [targetIso]);

    if (!targetIso || remainingMs <= 0) return null;
    const totalSec = Math.ceil(remainingMs / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

function isJobActive(job: DownloadJob): boolean {
    return (
        job.status === 'queued' ||
        job.status === 'running' ||
        job.status === 'pacing_wait'
    );
}

interface QueuePageViewProps {
    jobs: DownloadJob[];
    onCancelJob: (jobId: string) => void;
    onOpenLocalById: (paperId: string) => void;
    onRefreshAuth: () => void;
}

export function QueuePageView({
    jobs,
    onCancelJob,
    onOpenLocalById,
    onRefreshAuth,
}: QueuePageViewProps) {
    if (jobs.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-24 text-center">
                <Clock className="mb-3 h-10 w-10 text-[#CBD5E1] dark:text-[#3C4043]" />
                <p className="text-[14px] font-medium text-[#374151] dark:text-[#E3E3E3]">
                    No download jobs yet
                </p>
                <p className="mt-1 max-w-sm text-[12.5px] text-[#6B7280] dark:text-[#9AA0A6]">
                    Search online papers or click <strong>Import DOI / URL</strong> in the sidebar
                    to queue downloads with automatic Open-Access / CUHK routing.
                </p>
            </div>
        );
    }

    return (
        <div className="space-y-4 p-5">
            {jobs.map((job) => (
                <JobCard
                    key={job.id}
                    job={job}
                    onCancel={() => onCancelJob(job.id)}
                    onOpenLocalById={onOpenLocalById}
                    onRefreshAuth={onRefreshAuth}
                />
            ))}
        </div>
    );
}

function JobCard({
    job,
    onCancel,
    onOpenLocalById,
    onRefreshAuth,
}: {
    job: DownloadJob;
    onCancel: () => void;
    onOpenLocalById: (paperId: string) => void;
    onRefreshAuth: () => void;
}) {
    const [showLogs, setShowLogs] = useState(false);
    const countdown = useCountdown(job.status === 'pacing_wait' ? job.nextWakeAt : undefined);
    const active = isJobActive(job);
    const pct =
        job.summary.total > 0
            ? Math.round((job.summary.completed / job.summary.total) * 100)
            : 0;

    return (
        <div className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-2xs dark:border-[#333639] dark:bg-[#1E1F20]">
            {/* Job Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1F5F9] bg-[#FAFBFC] px-4 py-3 dark:border-[#282A2C] dark:bg-[#131314]/60">
                <div className="flex flex-wrap items-center gap-2.5">
                    <JobStatusBadge status={job.status} />
                    <span className="font-mono text-[12px] font-medium text-[#374151] dark:text-[#E3E3E3]">
                        {job.id}
                    </span>
                    <span className="text-[12px] text-[#6B7280] dark:text-[#9AA0A6]">
                        · {job.summary.completed}/{job.summary.total} done ({job.summary.pdfsDownloaded}{' '}
                        PDF
                        {job.summary.htmlSaved > 0 ? `, ${job.summary.htmlSaved} HTML` : ''}
                        {job.summary.errors > 0 ? `, ${job.summary.errors} errors` : ''})
                    </span>
                    <span className="rounded-md bg-[#F3F4F6] px-1.5 py-0.5 text-[11px] text-[#4B5563] dark:bg-[#282A2C] dark:text-[#C4C7C5]">
                        {job.authPreference}
                    </span>
                    {job.intervalMinutes > 0 && (
                        <span className="rounded-md bg-[#FEF7E0] px-1.5 py-0.5 text-[11px] text-[#B06000] dark:bg-[#3F2E00] dark:text-[#FDD663]">
                            {job.intervalMinutes}m pacing
                        </span>
                    )}
                </div>

                <div className="flex items-center gap-2">
                    <span className="text-[11.5px] text-[#6B7280] dark:text-[#9AA0A6]">
                        {new Date(job.createdAt).toLocaleTimeString()}
                    </span>
                    <button
                        type="button"
                        onClick={() => setShowLogs((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11.5px] font-medium text-[#4B5563] hover:bg-[#F3F4F6] dark:border-[#333639] dark:bg-[#282A2C] dark:text-[#E3E3E3] dark:hover:bg-[#333639]"
                    >
                        <Terminal className="h-3 w-3" />
                        Logs ({job.logs.length})
                    </button>
                    {active && (
                        <button
                            type="button"
                            onClick={onCancel}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#F5C2C7] bg-[#FCE8E6] px-2.5 py-1 text-[11.5px] font-medium text-[#C5221F] hover:bg-[#FAD2CF] dark:border-[#5C1A1B] dark:bg-[#3C1414] dark:text-[#F28B82]"
                        >
                            <Square className="h-3 w-3" />
                            Cancel
                        </button>
                    )}
                </div>
            </div>

            {/* Progress bar */}
            <div className="h-1 w-full bg-[#F1F5F9] dark:bg-[#282A2C]">
                <div
                    className={`h-full transition-all duration-300 ${
                        job.status === 'auth_expired' || job.status === 'failed'
                            ? 'bg-[#C5221F]'
                            : job.status === 'completed'
                              ? 'bg-[#137333]'
                              : 'bg-[#1A73E8] dark:bg-[#8AB4F8]'
                    }`}
                    style={{ width: `${pct}%` }}
                />
            </div>

            {/* Pacing wait banner */}
            {job.status === 'pacing_wait' && countdown && (
                <div className="flex items-center gap-2 border-b border-[#FDE68A] bg-[#FFFBEB] px-4 py-2 text-[12px] text-[#92400E] dark:border-[#5C4400] dark:bg-[#332600] dark:text-[#FDD663]">
                    <Clock className="h-3.5 w-3.5 shrink-0" />
                    <span>
                        Anti-bot pacing pause active — next paper starts in{' '}
                        <strong className="font-mono">{countdown}</strong>
                    </span>
                </div>
            )}

            {/* Auth expired banner */}
            {job.status === 'auth_expired' && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F5C2C7] bg-[#FCE8E6] px-4 py-2.5 text-[12px] text-[#991B1B] dark:border-[#5C1A1B] dark:bg-[#3C1414] dark:text-[#F28B82]">
                    <div className="flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>
                            {job.error ??
                                'CUHK session expired. Run pnpm run auth:login in your terminal, then refresh auth.'}
                        </span>
                    </div>
                    <button
                        type="button"
                        onClick={onRefreshAuth}
                        className="rounded-full bg-white px-3 py-1 text-[11.5px] font-medium text-[#991B1B] shadow-2xs hover:bg-[#FEF2F2] dark:bg-[#1E1F20] dark:text-[#F28B82]"
                    >
                        Refresh CUHK Session
                    </button>
                </div>
            )}

            {/* Paper items */}
            <div className="divide-y divide-[#F1F5F9] dark:divide-[#282A2C]">
                {job.items.map((item) => (
                    <div
                        key={`${job.id}-${item.index}`}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 text-[12.5px]"
                    >
                        <div className="min-w-0 flex-1">
                            <div className="truncate font-medium text-[#1F2937] dark:text-[#E3E3E3]">
                                {item.title}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#6B7280] dark:text-[#9AA0A6]">
                                {item.publisher && <span>{item.publisher}</span>}
                                {item.doi && <span className="font-mono">{item.doi}</span>}
                                {item.authModeUsed && (
                                    <span className="text-[#4B5563] dark:text-[#C4C7C5]">
                                        via {item.authModeUsed}
                                    </span>
                                )}
                                {item.message && (
                                    <span className="text-[#5F6368] dark:text-[#9AA0A6]">
                                        · {item.message}
                                    </span>
                                )}
                            </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                            <JobStatusBadge status={item.status} />
                            {(item.status === 'pdf_saved' ||
                                item.status === 'html_only' ||
                                item.status === 'skipped_existing') && (
                                <button
                                    type="button"
                                    onClick={() => onOpenLocalById(item.paperId)}
                                    className="inline-flex items-center gap-1 rounded-full bg-[#E8F0FE] px-2.5 py-1 text-[11.5px] font-medium text-[#1557B0] hover:bg-[#D2E3FC] dark:bg-[#1A355E] dark:text-[#8AB4F8]"
                                >
                                    <BookOpen className="h-3 w-3" />
                                    Open
                                </button>
                            )}
                        </div>
                    </div>
                ))}
            </div>

            {/* Collapsible Logs */}
            {showLogs && (
                <div className="max-h-48 overflow-y-auto border-t border-[#E5E7EB] bg-[#111827] p-3 font-mono text-[11px] leading-relaxed text-[#E5E7EB] dark:border-[#333639]">
                    {job.logs.length === 0 ? (
                        <div className="text-[#9CA3AF]">No log lines yet.</div>
                    ) : (
                        job.logs.map((line, idx) => <div key={idx}>{line}</div>)
                    )}
                </div>
            )}
        </div>
    );
}

interface FloatingQueueToastProps {
    jobs: DownloadJob[];
    onOpenQueuePage: () => void;
    onCancelJob: (jobId: string) => void;
}

export function FloatingQueueToast({
    jobs,
    onOpenQueuePage,
    onCancelJob,
}: FloatingQueueToastProps) {
    const [collapsed, setCollapsed] = useState(false);
    const [dismissedId, setDismissedId] = useState<string | null>(null);

    const activeJobs = jobs.filter(isJobActive);
    const featured = activeJobs[0] ?? jobs[0];

    const countdown = useCountdown(
        featured?.status === 'pacing_wait' ? featured.nextWakeAt : undefined,
    );

    if (!featured) return null;
    if (activeJobs.length === 0 && featured.id === dismissedId) return null;
    if (
        activeJobs.length === 0 &&
        featured.finishedAt &&
        Date.now() - new Date(featured.finishedAt).getTime() > 30_000
    ) {
        return null;
    }

    const activeItem = featured.items[featured.currentIndex];

    return (
        <div className="fixed right-5 bottom-5 z-40 w-80 overflow-hidden rounded-2xl border border-[#DADCE0] bg-white shadow-xl dark:border-[#333639] dark:bg-[#1E1F20]">
            <div className="flex items-center justify-between bg-[#1F2937] px-3.5 py-2.5 text-[12.5px] font-medium text-white dark:bg-[#131314]">
                <button
                    type="button"
                    onClick={onOpenQueuePage}
                    className="flex items-center gap-2 hover:underline"
                >
                    {activeJobs.length > 0 ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#8AB4F8]" />
                    ) : (
                        <Clock className="h-3.5 w-3.5 text-[#81C995]" />
                    )}
                    <span>
                        {activeJobs.length > 0
                            ? `Downloading (${featured.summary.completed}/${featured.summary.total})`
                            : featured.status === 'completed'
                              ? 'Download complete'
                              : `Job ${featured.status}`}
                    </span>
                </button>
                <div className="flex items-center gap-1">
                    <button
                        type="button"
                        onClick={() => setCollapsed((v) => !v)}
                        className="rounded p-1 text-white/75 hover:bg-white/10 hover:text-white"
                    >
                        {collapsed ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                        )}
                    </button>
                    {activeJobs.length === 0 && (
                        <button
                            type="button"
                            onClick={() => setDismissedId(featured.id)}
                            className="rounded p-1 text-white/75 hover:bg-white/10 hover:text-white"
                        >
                            <X className="h-3.5 w-3.5" />
                        </button>
                    )}
                </div>
            </div>

            {!collapsed && (
                <div className="space-y-2 p-3 text-[12px]">
                    {activeItem && (
                        <div className="truncate font-medium text-[#1F2937] dark:text-[#E3E3E3]">
                            {activeItem.title}
                        </div>
                    )}
                    {featured.status === 'pacing_wait' && countdown ? (
                        <div className="text-[11.5px] text-[#B06000] dark:text-[#FDD663]">
                            Anti-bot pause: next paper in{' '}
                            <strong className="font-mono">{countdown}</strong>
                        </div>
                    ) : (
                        <div className="text-[11.5px] text-[#5F6368] dark:text-[#9AA0A6]">
                            {featured.summary.pdfsDownloaded} PDFs saved · {featured.summary.errors}{' '}
                            errors
                        </div>
                    )}
                    <div className="flex items-center justify-between pt-1">
                        <button
                            type="button"
                            onClick={onOpenQueuePage}
                            className="text-[11.5px] font-medium text-[#1A73E8] hover:underline dark:text-[#8AB4F8]"
                        >
                            View Queue
                        </button>
                        {activeJobs.length > 0 && (
                            <button
                                type="button"
                                onClick={() => onCancelJob(featured.id)}
                                className="text-[11.5px] font-medium text-[#C5221F] hover:underline dark:text-[#F28B82]"
                            >
                                Cancel
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
