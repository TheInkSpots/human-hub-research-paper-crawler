import {
    AlertTriangle,
    BookOpen,
    CheckSquare,
    CloudDownload,
    ExternalLink,
    Globe,
    Info,
    Loader2,
    Lock,
    Square,
    X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatAuthors } from '../api/client';
import type { DiscoverResponse, RemotePaperCandidate } from '../api/types';
import { AccessStrategyBadge, DisciplineBadge, LocalStatusBadge } from './StatusBadge';

interface RemoteResultsProps {
    data?: DiscoverResponse;
    isLoading: boolean;
    error?: Error | null;
    selectedId: string | null;
    activeDownloadIds: Set<string>;
    onSelect: (candidate: RemotePaperCandidate) => void;
    onOpenLocalById: (paperId: string) => void;
    onQuickDownload: (
        candidate: RemotePaperCandidate,
        authPreference?: 'auto' | 'open-access-only' | 'ezproxy',
    ) => void;
    onOpenBatchAcquire: (candidates: RemotePaperCandidate[]) => void;
    onSaveMetadataBatch: (candidates: RemotePaperCandidate[]) => void;
}

export function RemoteResults({
    data,
    isLoading,
    error,
    selectedId,
    activeDownloadIds,
    onSelect,
    onOpenLocalById,
    onQuickDownload,
    onOpenBatchAcquire,
    onSaveMetadataBatch,
}: RemoteResultsProps) {
    const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());

    // Reset selection whenever a new search response arrives
    useEffect(() => {
        setCheckedIds(new Set());
    }, [data]);

    if (isLoading) {
        return (
            <div className="flex flex-col items-center justify-center py-20 text-center">
                <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#1A73E8]" />
                <p className="text-[13.5px] font-medium text-[#374151]">
                    Searching online academic databases...
                </p>
                <p className="mt-1 text-[12px] text-[#6B7280]">
                    Querying remote indices and checking local library status
                </p>
            </div>
        );
    }

    if (error) {
        return (
            <div className="m-4 rounded-xl border border-[#F5C2C7] bg-[#FCE8E6] p-4 text-[13px] text-[#C5221F]">
                <div className="flex items-center gap-2 font-medium">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    Online discovery failed
                </div>
                <p className="mt-1 text-[12.5px] text-[#991B1B]">{error.message}</p>
            </div>
        );
    }

    if (!data) {
        return (
            <div className="flex flex-col items-center justify-center py-20 text-center">
                <Globe className="mb-3 h-10 w-10 text-[#CBD5E1]" />
                <p className="text-[14px] font-medium text-[#374151]">
                    Search remote research databases
                </p>
                <p className="mt-1 max-w-md text-[12.5px] text-[#6B7280]">
                    Enter keywords in the search bar above and press <strong>Enter</strong> to
                    discover papers across OpenAlex, Crossref, DOAJ, Zenodo, PhilPapers, and more.
                    Download Free Open-Access papers with zero login, or paywalled journals via CUHK
                    EZproxy.
                </p>
            </div>
        );
    }

    const candidates = data.candidates;
    const selectableCandidates = candidates.filter(
        (c) => c.localStatus !== 'downloaded_pdf' && c.localStatus !== 'downloaded_html',
    );
    const allSelectableChecked =
        selectableCandidates.length > 0 &&
        selectableCandidates.every((c) => checkedIds.has(c.paper.id));

    const toggleCheck = (id: string) => {
        setCheckedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const toggleAll = () => {
        if (allSelectableChecked) {
            setCheckedIds(new Set());
        } else {
            setCheckedIds(new Set(selectableCandidates.map((c) => c.paper.id)));
        }
    };

    const selectedCandidates = candidates.filter((c) => checkedIds.has(c.paper.id));

    return (
        <div className="relative pb-20">
            {/* Provider & Metadata Banner */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] bg-[#FAFBFC] px-4 py-2.5 text-[12px] text-[#4B5563]">
                <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F0FE] px-2.5 py-0.5 font-medium text-[#1557B0]">
                        {data.provider}
                    </span>
                    <span>
                        <strong>{candidates.length}</strong> result
                        {candidates.length === 1 ? '' : 's'} for &ldquo;{data.query}&rdquo;
                    </span>
                    {data.sourceCounts && Object.keys(data.sourceCounts).length > 0 && (
                        <span className="text-[11px] text-[#6B7280]">
                            (
                            {Object.entries(data.sourceCounts)
                                .map(([k, v]) => `${k}: ${v}`)
                                .join(' · ')}
                            )
                        </span>
                    )}
                </div>

                {selectableCandidates.length > 0 && (
                    <button
                        type="button"
                        onClick={toggleAll}
                        className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] font-medium text-[#1A73E8] hover:bg-[#E8F0FE]"
                    >
                        {allSelectableChecked ? (
                            <CheckSquare className="h-3.5 w-3.5" />
                        ) : (
                            <Square className="h-3.5 w-3.5" />
                        )}
                        {allSelectableChecked
                            ? 'Deselect all'
                            : `Select ${selectableCandidates.length} un-downloaded`}
                    </button>
                )}
            </div>

            {/* Notices & Warnings */}
            {data.notices.length > 0 && (
                <div className="mx-4 mt-3 space-y-1.5">
                    {data.notices.map((notice, i) => (
                        <div
                            key={i}
                            className="flex items-start gap-2 rounded-xl border border-[#C2D7F8] bg-[#EFF6FF] px-3 py-2 text-[12px] text-[#1E40AF]"
                        >
                            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{notice}</span>
                        </div>
                    ))}
                </div>
            )}

            {data.warnings.length > 0 && (
                <div className="mx-4 mt-2.5 space-y-1.5">
                    {data.warnings.map((warning, i) => (
                        <div
                            key={i}
                            className="flex items-start gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-[12px] text-[#92400E]"
                        >
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{warning}</span>
                        </div>
                    ))}
                </div>
            )}

            {candidates.length === 0 ? (
                <div className="py-16 text-center text-[13px] text-[#6B7280]">
                    No remote candidates found. Try broader keywords, switch Online Source Mode, or
                    clear publisher/year filters.
                </div>
            ) : (
                <div className="divide-y divide-[#F1F5F9]">
                    {candidates.map((cand) => {
                        const p = cand.paper;
                        const isSelected = p.id === selectedId;
                        const isChecked = checkedIds.has(p.id);
                        const isLocal =
                            cand.localStatus === 'downloaded_pdf' ||
                            cand.localStatus === 'downloaded_html';
                        const isDownloading = activeDownloadIds.has(p.id);
                        const isBlocked = Boolean(cand.blockedReason);

                        return (
                            <div
                                key={p.id}
                                onClick={() => onSelect(cand)}
                                className={`flex cursor-pointer items-start gap-3 px-4 py-3 transition ${
                                    isSelected ? 'bg-[#E8F0FE]/65' : 'hover:bg-[#F8FAFC]'
                                }`}
                            >
                                {/* Selection Checkbox */}
                                <div
                                    className="pt-0.5"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (!isLocal) toggleCheck(p.id);
                                    }}
                                >
                                    <button
                                        type="button"
                                        disabled={isLocal}
                                        className={`rounded p-0.5 ${
                                            isLocal
                                                ? 'cursor-default text-[#D1D5DB]'
                                                : isChecked
                                                  ? 'text-[#1A73E8]'
                                                  : 'text-[#9CA3AF] hover:text-[#4B5563]'
                                        }`}
                                        title={
                                            isLocal
                                                ? 'Already in your library'
                                                : 'Select for batch download'
                                        }
                                    >
                                        {isChecked ? (
                                            <CheckSquare className="h-4 w-4" />
                                        ) : (
                                            <Square className="h-4 w-4" />
                                        )}
                                    </button>
                                </div>

                                {/* Paper Metadata */}
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <h3 className="text-[13.5px] leading-snug font-medium text-[#111827]">
                                            {p.title}
                                        </h3>
                                    </div>

                                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#5F6368]">
                                        <span>{formatAuthors(p.authors)}</span>
                                        {p.year && <span>· {p.year}</span>}
                                        {(p.venue || p.publisher) && (
                                            <span className="truncate">
                                                · {p.venue ?? p.publisher}
                                            </span>
                                        )}
                                        {p.citationCount !== undefined && (
                                            <span className="font-medium text-[#374151]">
                                                · {p.citationCount.toLocaleString()} citations
                                            </span>
                                        )}
                                    </div>

                                    {p.abstract && (
                                        <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-[#6B7280]">
                                            {p.abstract}
                                        </p>
                                    )}

                                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                        <LocalStatusBadge status={cand.localStatus} />
                                        <AccessStrategyBadge
                                            strategy={cand.accessStrategy}
                                            blocked={isBlocked}
                                        />
                                        <DisciplineBadge discipline={p.discipline} />
                                        <span className="rounded-md bg-[#F3F4F6] px-1.5 py-0.5 text-[10.5px] text-[#6B7280]">
                                            {p.sourceDatabase}
                                        </span>
                                        {p.doi && (
                                            <span className="font-mono text-[10.5px] text-[#6B7280]">
                                                DOI: {p.doi}
                                            </span>
                                        )}
                                    </div>
                                </div>

                                {/* Smart Action Column */}
                                <div
                                    className="flex shrink-0 flex-col items-end gap-1.5"
                                    onClick={(e) => e.stopPropagation()}
                                >
                                    {isLocal ? (
                                        <button
                                            type="button"
                                            onClick={() => onOpenLocalById(p.id)}
                                            className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F4EA] px-3 py-1.5 text-[12px] font-medium text-[#137333] transition hover:bg-[#CEEAD6]"
                                        >
                                            <BookOpen className="h-3.5 w-3.5" />
                                            Open Local
                                        </button>
                                    ) : isDownloading ? (
                                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E8F0FE] px-3 py-1.5 text-[12px] font-medium text-[#1A73E8]">
                                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                            Queued...
                                        </span>
                                    ) : cand.accessStrategy === 'open_access' ? (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                onQuickDownload(cand, 'open-access-only')
                                            }
                                            className="inline-flex items-center gap-1.5 rounded-full bg-[#007B83] px-3 py-1.5 text-[12px] font-medium text-white shadow-2xs transition hover:bg-[#00636A]"
                                        >
                                            <CloudDownload className="h-3.5 w-3.5" />
                                            Download (Free OA)
                                        </button>
                                    ) : cand.canDownloadNow ? (
                                        <button
                                            type="button"
                                            onClick={() => onQuickDownload(cand, 'auto')}
                                            className="inline-flex items-center gap-1.5 rounded-full bg-[#1A73E8] px-3 py-1.5 text-[12px] font-medium text-white shadow-2xs transition hover:bg-[#1557B0]"
                                        >
                                            <CloudDownload className="h-3.5 w-3.5" />
                                            Download (CUHK)
                                        </button>
                                    ) : (
                                        <div className="flex flex-col items-end gap-1">
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    onQuickDownload(cand, 'open-access-only')
                                                }
                                                title="Try Unpaywall / Free OA mirror without CUHK login"
                                                className="inline-flex items-center gap-1.5 rounded-full border border-[#D1D5DB] bg-white px-3 py-1.5 text-[12px] font-medium text-[#374151] transition hover:bg-[#F3F4F6]"
                                            >
                                                <Globe className="h-3.5 w-3.5 text-[#007B83]" />
                                                Try Free OA
                                            </button>
                                            <span
                                                className="inline-flex items-center gap-1 text-[10.5px] text-[#B06000]"
                                                title="Run pnpm run auth:login in terminal to enable CUHK EZproxy downloads"
                                            >
                                                <Lock className="h-3 w-3" />
                                                CUHK login needed
                                            </span>
                                        </div>
                                    )}

                                    <a
                                        href={p.canonicalUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1 text-[11px] text-[#5F6368] hover:text-[#1A73E8] hover:underline"
                                    >
                                        Publisher page
                                        <ExternalLink className="h-3 w-3" />
                                    </a>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Google Drive-style Floating Selection Action Bar */}
            {selectedCandidates.length > 0 && (
                <div className="fixed bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-full border border-[#1E3A8A]/20 bg-[#1F2937] px-4 py-2 text-[12.5px] text-white shadow-xl">
                    <span className="font-medium">
                        {selectedCandidates.length} selected
                    </span>
                    <div className="h-4 w-px bg-white/20" />
                    <button
                        type="button"
                        onClick={() => {
                            onOpenBatchAcquire(selectedCandidates);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#1A73E8] px-3 py-1 font-medium text-white transition hover:bg-[#2B7DE9]"
                    >
                        <CloudDownload className="h-3.5 w-3.5" />
                        Download Selected (Paced)
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            onSaveMetadataBatch(selectedCandidates);
                            setCheckedIds(new Set());
                        }}
                        className="rounded-full bg-white/10 px-3 py-1 font-medium text-white/90 transition hover:bg-white/20"
                    >
                        Save Metadata Only
                    </button>
                    <button
                        type="button"
                        onClick={() => setCheckedIds(new Set())}
                        title="Clear selection"
                        className="rounded-full p-1 text-white/70 hover:bg-white/10 hover:text-white"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>
            )}
        </div>
    );
}
