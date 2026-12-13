import { useMutation } from '@tanstack/react-query';
import { Clock, CloudDownload, Loader2, ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { enqueueDownloadJob } from '../api/client';
import type { DownloadJob, RemotePaperCandidate } from '../api/types';

interface AcquireModalProps {
    candidates: RemotePaperCandidate[];
    onClose: () => void;
    onJobCreated: (job: DownloadJob) => void;
}

export function AcquireModal({ candidates, onClose, onJobCreated }: AcquireModalProps) {
    const oaCount = candidates.filter((c) => c.accessStrategy === 'open_access').length;
    const cuhkCount = candidates.length - oaCount;

    const [authPreference, setAuthPreference] = useState<
        'auto' | 'open-access-only' | 'ezproxy'
    >(cuhkCount === 0 ? 'open-access-only' : 'auto');
    const [intervalMinutes, setIntervalMinutes] = useState<number>(
        cuhkCount > 1 ? 5 : candidates.length > 1 ? 1 : 0,
    );
    const [jitter, setJitter] = useState(true);
    const [metadataOnly, setMetadataOnly] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const totalWaitMins = Math.max(0, candidates.length - 1) * intervalMinutes;
    const estimatedLabel =
        metadataOnly || intervalMinutes === 0 || candidates.length <= 1
            ? 'Immediate (~few seconds per paper)'
            : totalWaitMins >= 60
              ? `~${(totalWaitMins / 60).toFixed(1)} hours (${intervalMinutes} min × ${candidates.length - 1} gaps)`
              : `~${totalWaitMins} minutes (${intervalMinutes} min × ${candidates.length - 1} gaps)`;

    const enqueueMutation = useMutation({
        mutationFn: () =>
            enqueueDownloadJob({
                targets: candidates.map((c) => ({ paper: c.paper })),
                authPreference,
                intervalMinutes: metadataOnly ? 0 : intervalMinutes,
                jitter,
                metadataOnly,
            }),
        onSuccess: (res) => {
            onJobCreated(res.job);
            onClose();
        },
        onError: (err: Error) => setErrorMsg(err.message),
    });

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]"
            onClick={onClose}
        >
            <div
                className="w-full max-w-lg rounded-2xl border border-[#E5E7EB] bg-white shadow-2xl dark:border-[#333639] dark:bg-[#1E1F20]"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-3.5 dark:border-[#333639]">
                    <div className="flex items-center gap-2">
                        <CloudDownload className="h-4 w-4 text-[#1A73E8] dark:text-[#8AB4F8]" />
                        <h2 className="text-[14.5px] font-semibold text-[#111827] dark:text-[#E3E3E3]">
                            Download {candidates.length} Selected Paper
                            {candidates.length === 1 ? '' : 's'}
                        </h2>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-full p-1 text-[#5F6368] hover:bg-[#F3F4F6] dark:text-[#9AA0A6] dark:hover:bg-[#282A2C]"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                <div className="space-y-4 p-5 text-[12.5px]">
                    {/* Breakdown summary */}
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E5E7EB] bg-[#F8FAFD] px-3.5 py-2.5 text-[12px] text-[#374151] dark:border-[#333639] dark:bg-[#131314] dark:text-[#C4C7C5]">
                        <span>
                            <strong>{oaCount}</strong> Free Open-Access
                        </span>
                        <span className="text-[#CBD5E1] dark:text-[#3C4043]">·</span>
                        <span>
                            <strong>{cuhkCount}</strong> Publisher / CUHK Institutional
                        </span>
                    </div>

                    {/* Auth Strategy */}
                    <div>
                        <label className="mb-1.5 block font-medium text-[#374151] dark:text-[#C4C7C5]">
                            Acquisition Routing
                        </label>
                        <select
                            value={authPreference}
                            onChange={(e) =>
                                setAuthPreference(
                                    e.target.value as 'auto' | 'open-access-only' | 'ezproxy',
                                )
                            }
                            className="w-full rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-[12.5px] text-[#111827] dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                        >
                            <option value="auto">
                                Auto — Free Open-Access first, CUHK EZproxy fallback
                            </option>
                            <option value="open-access-only">
                                Free Open-Access Only (Zero university login)
                            </option>
                            <option value="ezproxy">CUHK Institutional EZproxy</option>
                        </select>
                    </div>

                    {/* Anti-Bot Pacing Interval */}
                    {!metadataOnly && (
                        <div>
                            <label className="mb-1.5 flex items-center gap-1.5 font-medium text-[#374151] dark:text-[#C4C7C5]">
                                <Clock className="h-3.5 w-3.5 text-[#5F6368] dark:text-[#9AA0A6]" />
                                Anti-Bot Pacing Interval
                            </label>
                            <div className="grid grid-cols-4 gap-2">
                                {[
                                    { mins: 0, label: '0 min', sub: 'OA / Fast' },
                                    { mins: 1, label: '1 min', sub: 'Light' },
                                    { mins: 5, label: '5 min', sub: 'Balanced' },
                                    { mins: 10, label: '10 min', sub: 'Stealth' },
                                ].map((opt) => (
                                    <button
                                        key={opt.mins}
                                        type="button"
                                        onClick={() => setIntervalMinutes(opt.mins)}
                                        className={`flex flex-col items-center rounded-xl border px-2 py-2 transition ${
                                            intervalMinutes === opt.mins
                                                ? 'border-[#1A73E8] bg-[#E8F0FE] text-[#1557B0] dark:border-[#8AB4F8] dark:bg-[#1A355E] dark:text-[#8AB4F8]'
                                                : 'border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F9FAFB] dark:border-[#333639] dark:bg-[#131314] dark:text-[#C4C7C5] dark:hover:bg-[#282A2C]'
                                        }`}
                                    >
                                        <span className="text-[12.5px] font-semibold">
                                            {opt.label}
                                        </span>
                                        <span className="text-[10.5px] opacity-75">{opt.sub}</span>
                                    </button>
                                ))}
                            </div>

                            <div className="mt-2.5 flex items-center justify-between text-[11.5px] text-[#5F6368] dark:text-[#9AA0A6]">
                                <label className="flex items-center gap-1.5">
                                    <input
                                        type="checkbox"
                                        checked={jitter}
                                        onChange={(e) => setJitter(e.target.checked)}
                                        className="rounded border-[#D1D5DB]"
                                    />
                                    Add ±15% human-like timing jitter
                                </label>
                            </div>
                        </div>
                    )}

                    {/* Estimated duration */}
                    <div className="flex items-start gap-2 rounded-xl bg-[#F3F4F6] px-3 py-2 text-[12px] text-[#374151] dark:bg-[#131314] dark:text-[#E3E3E3]">
                        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#137333] dark:text-[#81C995]" />
                        <div>
                            <div className="font-medium">Estimated batch time: {estimatedLabel}</div>
                            <div className="text-[11px] text-[#6B7280] dark:text-[#9AA0A6]">
                                Downloads run safely in the background with automatic CUHK
                                session-expiry detection.
                            </div>
                        </div>
                    </div>

                    <label className="flex items-center gap-2 text-[12px] text-[#4B5563] dark:text-[#C4C7C5]">
                        <input
                            type="checkbox"
                            checked={metadataOnly}
                            onChange={(e) => setMetadataOnly(e.target.checked)}
                            className="rounded border-[#D1D5DB]"
                        />
                        Save metadata to catalog only (skip PDF downloads)
                    </label>

                    {errorMsg && (
                        <div className="rounded-lg bg-[#FCE8E6] px-3 py-2 text-[12px] text-[#C5221F] dark:bg-[#3C1414] dark:text-[#F28B82]">
                            {errorMsg}
                        </div>
                    )}
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-[#E5E7EB] px-5 py-3 dark:border-[#333639]">
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-full px-4 py-1.5 text-[12.5px] font-medium text-[#5F6368] hover:bg-[#F3F4F6] dark:text-[#9AA0A6] dark:hover:bg-[#282A2C]"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={() => enqueueMutation.mutate()}
                        disabled={enqueueMutation.isPending}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#1A73E8] px-4 py-1.5 text-[12.5px] font-medium text-white shadow-2xs transition hover:bg-[#1557B0] disabled:opacity-50 dark:bg-[#8AB4F8] dark:text-[#131314] dark:hover:bg-[#A8C7FA]"
                    >
                        {enqueueMutation.isPending ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <CloudDownload className="h-3.5 w-3.5" />
                        )}
                        Start Background Job
                    </button>
                </div>
            </div>
        </div>
    );
}
