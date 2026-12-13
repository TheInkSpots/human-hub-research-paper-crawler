import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
    AlertTriangle,
    BookOpen,
    Check,
    CloudDownload,
    Copy,
    Download,
    ExternalLink,
    FileText,
    Globe,
    Loader2,
    RefreshCw,
    Save,
    Trash2,
    X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
    deletePaper,
    extractPaperText,
    fetchPaperDetail,
    formatAuthors,
    formatBytes,
    getPdfUrl,
    patchPaper,
} from '../api/client';
import type { Discipline, LibraryPaper, RemotePaperCandidate } from '../api/types';
import {
    AccessStrategyBadge,
    DisciplineBadge,
    LocalStatusBadge,
    UploadedBadge,
} from './StatusBadge';

interface DetailsDrawerProps {
    localPaper: LibraryPaper | null;
    remoteCandidate: RemotePaperCandidate | null;
    onClose: () => void;
    onOpenReader: (paper: LibraryPaper) => void;
    onOpenLocalById: (paperId: string) => void;
    onQuickDownload: (
        candidate: RemotePaperCandidate,
        authPreference?: 'auto' | 'open-access-only' | 'ezproxy',
    ) => void;
    onSaveMetadataOnly: (candidate: RemotePaperCandidate) => void;
    onDeleted: (paperId: string) => void;
    onToast: (message: string) => void;
}

export function DetailsDrawer({
    localPaper,
    remoteCandidate,
    onClose,
    onOpenReader,
    onOpenLocalById,
    onQuickDownload,
    onSaveMetadataOnly,
    onDeleted,
    onToast,
}: DetailsDrawerProps) {
    const queryClient = useQueryClient();
    const [copiedBibtex, setCopiedBibtex] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);

    // Editable fields for local paper
    const [disciplineDraft, setDisciplineDraft] = useState<string>('');
    const [keywordsDraft, setKeywordsDraft] = useState<string>('');

    const detailQuery = useQuery({
        queryKey: ['paper-detail', localPaper?.id],
        queryFn: () => fetchPaperDetail(localPaper!.id),
        enabled: Boolean(localPaper?.id),
    });

    const resolvedLocal = detailQuery.data ?? localPaper;

    useEffect(() => {
        setConfirmDelete(false);
        setCopiedBibtex(false);
        if (resolvedLocal) {
            setDisciplineDraft(resolvedLocal.metadata.discipline ?? 'humanities');
            setKeywordsDraft((resolvedLocal.metadata.keywords ?? []).join(', '));
        }
    }, [resolvedLocal?.id, resolvedLocal?.metadata.discipline, resolvedLocal?.metadata.keywords]);

    const saveMutation = useMutation({
        mutationFn: () => {
            const keywords = keywordsDraft
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);
            return patchPaper(localPaper!.id, {
                discipline: disciplineDraft as Discipline,
                keywords,
            });
        },
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ['library'] });
            void queryClient.invalidateQueries({ queryKey: ['library-summary'] });
            void queryClient.invalidateQueries({ queryKey: ['paper-detail', localPaper?.id] });
            onToast('Metadata updated.');
        },
        onError: (err: Error) => onToast(`Save failed: ${err.message}`),
    });

    const extractMutation = useMutation({
        mutationFn: () => extractPaperText(localPaper!.id),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ['library'] });
            void queryClient.invalidateQueries({ queryKey: ['paper-detail', localPaper?.id] });
            onToast('PDF text re-extracted.');
        },
        onError: (err: Error) => onToast(`Text extraction failed: ${err.message}`),
    });

    const deleteMutation = useMutation({
        mutationFn: () => deletePaper(localPaper!.id),
        onSuccess: () => {
            const id = localPaper!.id;
            void queryClient.invalidateQueries({ queryKey: ['library'] });
            void queryClient.invalidateQueries({ queryKey: ['library-summary'] });
            onDeleted(id);
            onToast('Paper removed from library.');
        },
        onError: (err: Error) => onToast(`Delete failed: ${err.message}`),
    });

    const copyBibtex = async () => {
        if (!detailQuery.data?.bibtex) return;
        try {
            await navigator.clipboard.writeText(detailQuery.data.bibtex);
            setCopiedBibtex(true);
            setTimeout(() => setCopiedBibtex(false), 1800);
        } catch {
            onToast('Could not copy BibTeX to clipboard.');
        }
    };

    return (
        <aside className="flex h-full w-[356px] shrink-0 flex-col border-l border-[#E5E7EB] bg-white dark:border-[#333639] dark:bg-[#1E1F20]">
            {/* Drawer Header */}
            <div className="flex h-12 shrink-0 items-center justify-between border-b border-[#E5E7EB] px-4 dark:border-[#333639]">
                <span className="text-[13px] font-semibold text-[#1F2937] dark:text-[#E3E3E3]">
                    {resolvedLocal
                        ? 'Paper Details'
                        : remoteCandidate
                          ? 'Remote Paper Preview'
                          : 'Details'}
                </span>
                <button
                    type="button"
                    onClick={onClose}
                    title="Close details panel (i)"
                    className="rounded-full p-1 text-[#5F6368] hover:bg-[#F3F4F6] dark:text-[#9AA0A6] dark:hover:bg-[#282A2C]"
                >
                    <X className="h-4 w-4" />
                </button>
            </div>

            {/* Empty State */}
            {!resolvedLocal && !remoteCandidate && (
                <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
                    <FileText className="mb-3 h-10 w-10 text-[#CBD5E1] dark:text-[#3C4043]" />
                    <p className="text-[13px] font-medium text-[#4B5563] dark:text-[#C4C7C5]">
                        Select a paper to view details
                    </p>
                    <p className="mt-1 text-[12px] text-[#6B7280] dark:text-[#9AA0A6]">
                        Inspect metadata, abstract, BibTeX citations, file hashes, or download
                        options.
                    </p>
                </div>
            )}

            {/* Local Paper Inspector */}
            {resolvedLocal && (
                <div className="flex-1 space-y-4 overflow-y-auto p-4 text-[12.5px]">
                    {/* Badges + Title */}
                    <div>
                        <div className="mb-2 flex flex-wrap items-center gap-1.5">
                            <LocalStatusBadge status={resolvedLocal.localStatus} />
                            {resolvedLocal.isUserUploaded && <UploadedBadge />}
                            <DisciplineBadge discipline={resolvedLocal.metadata.discipline} />
                            {resolvedLocal.availability.needsOcr && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF7E0] px-2 py-0.5 text-[11px] font-medium text-[#B06000] dark:bg-[#3F2E00] dark:text-[#FDD663]">
                                    <AlertTriangle className="h-3 w-3" />
                                    Needs OCR
                                </span>
                            )}
                        </div>
                        <h2 className="font-serif text-[15px] leading-snug font-semibold text-[#111827] dark:text-[#E3E3E3]">
                            {resolvedLocal.metadata.title}
                        </h2>
                        <p className="mt-1 text-[12px] text-[#4B5563] dark:text-[#C4C7C5]">
                            {formatAuthors(resolvedLocal.metadata.authors)}
                        </p>
                    </div>

                    {/* Primary CTAs */}
                    <div className="flex flex-wrap gap-2">
                        {(resolvedLocal.availability.hasPdf ||
                            resolvedLocal.availability.hasMarkdown ||
                            resolvedLocal.availability.hasText) && (
                            <button
                                type="button"
                                onClick={() => onOpenReader(resolvedLocal)}
                                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#1A73E8] px-3 py-2 text-[12.5px] font-medium text-white shadow-2xs transition hover:bg-[#1557B0] dark:bg-[#8AB4F8] dark:text-[#131314] dark:hover:bg-[#A8C7FA]"
                            >
                                <BookOpen className="h-3.5 w-3.5" />
                                Read Paper
                            </button>
                        )}
                        {resolvedLocal.availability.hasPdf && (
                            <a
                                href={getPdfUrl(resolvedLocal.id, true)}
                                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[#DADCE0] bg-white px-3 py-2 text-[12.5px] font-medium text-[#374151] transition hover:bg-[#F3F4F6] dark:border-[#333639] dark:bg-[#282A2C] dark:text-[#E3E3E3] dark:hover:bg-[#333639]"
                            >
                                <Download className="h-3.5 w-3.5" />
                                PDF
                            </a>
                        )}
                        <button
                            type="button"
                            onClick={copyBibtex}
                            disabled={!detailQuery.data?.bibtex}
                            className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[#DADCE0] bg-white px-3 py-2 text-[12.5px] font-medium text-[#374151] transition hover:bg-[#F3F4F6] disabled:opacity-50 dark:border-[#333639] dark:bg-[#282A2C] dark:text-[#E3E3E3] dark:hover:bg-[#333639]"
                        >
                            {copiedBibtex ? (
                                <Check className="h-3.5 w-3.5 text-[#137333] dark:text-[#81C995]" />
                            ) : (
                                <Copy className="h-3.5 w-3.5" />
                            )}
                            {copiedBibtex ? 'Copied' : 'BibTeX'}
                        </button>
                    </div>

                    {/* Abstract */}
                    {resolvedLocal.metadata.abstract && (
                        <div>
                            <h3 className="mb-1 text-[11px] font-semibold tracking-wider text-[#5F6368] uppercase dark:text-[#9AA0A6]">
                                Abstract
                            </h3>
                            <p className="max-h-40 overflow-y-auto rounded-xl border border-[#F1F5F9] bg-[#F9FAFB] p-2.5 text-[12px] leading-relaxed text-[#374151] dark:border-[#282A2C] dark:bg-[#131314] dark:text-[#C4C7C5]">
                                {resolvedLocal.metadata.abstract}
                            </p>
                        </div>
                    )}

                    {/* Bibliographic Properties */}
                    <div className="space-y-1.5 rounded-xl border border-[#F1F5F9] bg-[#FAFBFC] p-3 text-[12px] dark:border-[#282A2C] dark:bg-[#131314]">
                        <MetaRow label="Year" value={String(resolvedLocal.metadata.year ?? '—')} />
                        <MetaRow label="Venue" value={resolvedLocal.metadata.venue ?? '—'} />
                        <MetaRow
                            label="Publisher"
                            value={resolvedLocal.metadata.publisher ?? '—'}
                        />
                        <MetaRow
                            label="Source DB"
                            value={resolvedLocal.metadata.sourceDatabase}
                        />
                        {resolvedLocal.metadata.citationCount !== undefined && (
                            <MetaRow
                                label="Citations"
                                value={resolvedLocal.metadata.citationCount.toLocaleString()}
                            />
                        )}
                        {resolvedLocal.metadata.doi && (
                            <div className="flex items-start justify-between gap-2">
                                <span className="shrink-0 text-[#6B7280] dark:text-[#9AA0A6]">
                                    DOI
                                </span>
                                <a
                                    href={`https://doi.org/${resolvedLocal.metadata.doi}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="truncate font-mono text-[11.5px] text-[#1A73E8] hover:underline dark:text-[#8AB4F8]"
                                >
                                    {resolvedLocal.metadata.doi}
                                </a>
                            </div>
                        )}
                        {resolvedLocal.metadata.canonicalUrl &&
                            !resolvedLocal.metadata.canonicalUrl.startsWith(
                                'https://local.human-hub/',
                            ) && (
                                <div className="flex items-start justify-between gap-2">
                                    <span className="shrink-0 text-[#6B7280] dark:text-[#9AA0A6]">
                                        Source
                                    </span>
                                    <a
                                        href={resolvedLocal.metadata.canonicalUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1 truncate text-[#1A73E8] hover:underline dark:text-[#8AB4F8]"
                                    >
                                        Open URL
                                        <ExternalLink className="h-3 w-3 shrink-0" />
                                    </a>
                                </div>
                            )}
                    </div>

                    {/* Editable Organization (Discipline & Tags) */}
                    <div className="space-y-2.5 border-t border-[#E5E7EB] pt-3 dark:border-[#333639]">
                        <h3 className="text-[11px] font-semibold tracking-wider text-[#5F6368] uppercase dark:text-[#9AA0A6]">
                            Organize
                        </h3>
                        <div>
                            <label className="mb-1 block text-[11.5px] text-[#5F6368] dark:text-[#9AA0A6]">
                                Discipline Folder
                            </label>
                            <select
                                value={disciplineDraft}
                                onChange={(e) => setDisciplineDraft(e.target.value)}
                                className="w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-[12.5px] text-[#1F2937] dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                            >
                                <option value="history">History</option>
                                <option value="archaeology">Archaeology</option>
                                <option value="philosophy">Philosophy</option>
                                <option value="humanities">Humanities</option>
                            </select>
                        </div>
                        <div>
                            <label className="mb-1 block text-[11.5px] text-[#5F6368] dark:text-[#9AA0A6]">
                                Keywords (comma-separated)
                            </label>
                            <input
                                type="text"
                                value={keywordsDraft}
                                onChange={(e) => setKeywordsDraft(e.target.value)}
                                placeholder="e.g. Aristotle, ethics, bronze age"
                                className="w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-[12.5px] text-[#1F2937] dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                            />
                        </div>
                        <button
                            type="button"
                            onClick={() => saveMutation.mutate()}
                            disabled={saveMutation.isPending}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DADCE0] bg-white px-3 py-1.5 text-[12px] font-medium text-[#1F2937] transition hover:bg-[#F3F4F6] disabled:opacity-50 dark:border-[#333639] dark:bg-[#282A2C] dark:text-[#E3E3E3] dark:hover:bg-[#333639]"
                        >
                            {saveMutation.isPending ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <Save className="h-3.5 w-3.5 text-[#1A73E8] dark:text-[#8AB4F8]" />
                            )}
                            Save Changes
                        </button>
                    </div>

                    {/* Local File Info & Maintenance */}
                    <div className="space-y-2 border-t border-[#E5E7EB] pt-3 dark:border-[#333639]">
                        <h3 className="text-[11px] font-semibold tracking-wider text-[#5F6368] uppercase dark:text-[#9AA0A6]">
                            Local Files
                        </h3>
                        <div className="space-y-1 text-[11.5px] text-[#5F6368] dark:text-[#9AA0A6]">
                            <MetaRow
                                label="PDF Size"
                                value={formatBytes(resolvedLocal.availability.pdfByteSize)}
                            />
                            {resolvedLocal.availability.pageCount && (
                                <MetaRow
                                    label="Pages"
                                    value={`${resolvedLocal.availability.pageCount} pages`}
                                />
                            )}
                            {resolvedLocal.availability.authModeUsed && (
                                <MetaRow
                                    label="Acquired via"
                                    value={resolvedLocal.availability.authModeUsed}
                                />
                            )}
                            {resolvedLocal.availability.pdfSha256 && (
                                <MetaRow
                                    label="SHA-256"
                                    value={resolvedLocal.availability.pdfSha256.slice(0, 16) + '…'}
                                    mono
                                />
                            )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                            {resolvedLocal.availability.hasPdf && (
                                <button
                                    type="button"
                                    onClick={() => extractMutation.mutate()}
                                    disabled={extractMutation.isPending}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-[11.5px] font-medium text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-50 dark:border-[#333639] dark:text-[#E3E3E3] dark:hover:bg-[#282A2C]"
                                >
                                    <RefreshCw
                                        className={`h-3 w-3 ${extractMutation.isPending ? 'animate-spin' : ''}`}
                                    />
                                    Re-extract Text
                                </button>
                            )}

                            {!confirmDelete ? (
                                <button
                                    type="button"
                                    onClick={() => setConfirmDelete(true)}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-transparent px-2.5 py-1.5 text-[11.5px] font-medium text-[#C5221F] hover:bg-[#FCE8E6] dark:text-[#F28B82] dark:hover:bg-[#3C1414]"
                                >
                                    <Trash2 className="h-3 w-3" />
                                    Delete
                                </button>
                            ) : (
                                <div className="flex items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => deleteMutation.mutate()}
                                        disabled={deleteMutation.isPending}
                                        className="rounded-lg bg-[#C5221F] px-2.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#A50E0E] disabled:opacity-50"
                                    >
                                        {deleteMutation.isPending ? 'Deleting…' : 'Confirm Delete'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setConfirmDelete(false)}
                                        className="rounded-lg px-2 py-1.5 text-[11.5px] text-[#5F6368] hover:bg-[#F3F4F6] dark:text-[#9AA0A6] dark:hover:bg-[#282A2C]"
                                    >
                                        Cancel
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Remote Candidate Preview */}
            {!resolvedLocal && remoteCandidate && (
                <div className="flex-1 space-y-4 overflow-y-auto p-4 text-[12.5px]">
                    <div>
                        <div className="mb-2 flex flex-wrap items-center gap-1.5">
                            <LocalStatusBadge status={remoteCandidate.localStatus} />
                            <AccessStrategyBadge
                                strategy={remoteCandidate.accessStrategy}
                                blocked={Boolean(remoteCandidate.blockedReason)}
                            />
                            <DisciplineBadge discipline={remoteCandidate.paper.discipline} />
                        </div>
                        <h2 className="font-serif text-[15px] leading-snug font-semibold text-[#111827] dark:text-[#E3E3E3]">
                            {remoteCandidate.paper.title}
                        </h2>
                        <p className="mt-1 text-[12px] text-[#4B5563] dark:text-[#C4C7C5]">
                            {formatAuthors(remoteCandidate.paper.authors)}
                        </p>
                    </div>

                    {/* Acquisition CTAs */}
                    <div className="space-y-2">
                        {remoteCandidate.localStatus === 'downloaded_pdf' ||
                        remoteCandidate.localStatus === 'downloaded_html' ? (
                            <button
                                type="button"
                                onClick={() => onOpenLocalById(remoteCandidate.paper.id)}
                                className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#137333] px-3 py-2 text-[12.5px] font-medium text-white hover:bg-[#0F5D29]"
                            >
                                <BookOpen className="h-3.5 w-3.5" />
                                Open in My Library
                            </button>
                        ) : (
                            <>
                                {remoteCandidate.accessStrategy === 'open_access' ? (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            onQuickDownload(remoteCandidate, 'open-access-only')
                                        }
                                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#007B83] px-3 py-2 text-[12.5px] font-medium text-white hover:bg-[#00636A]"
                                    >
                                        <CloudDownload className="h-4 w-4" />
                                        Download PDF (Free Open Access)
                                    </button>
                                ) : remoteCandidate.canDownloadNow ? (
                                    <button
                                        type="button"
                                        onClick={() => onQuickDownload(remoteCandidate, 'auto')}
                                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#1A73E8] px-3 py-2 text-[12.5px] font-medium text-white hover:bg-[#1557B0] dark:bg-[#8AB4F8] dark:text-[#131314] dark:hover:bg-[#A8C7FA]"
                                    >
                                        <CloudDownload className="h-4 w-4" />
                                        Download via CUHK EZproxy
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            onQuickDownload(remoteCandidate, 'open-access-only')
                                        }
                                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#007B83] px-3 py-2 text-[12.5px] font-medium text-white hover:bg-[#00636A]"
                                    >
                                        <Globe className="h-4 w-4" />
                                        Try Free OA (Unpaywall Check)
                                    </button>
                                )}

                                <button
                                    type="button"
                                    onClick={() => onSaveMetadataOnly(remoteCandidate)}
                                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-[#DADCE0] bg-white px-3 py-1.5 text-[12px] font-medium text-[#374151] hover:bg-[#F3F4F6] dark:border-[#333639] dark:bg-[#282A2C] dark:text-[#E3E3E3] dark:hover:bg-[#333639]"
                                >
                                    Save Metadata to Catalog Only
                                </button>
                            </>
                        )}
                    </div>

                    {remoteCandidate.blockedReason && (
                        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-[11.5px] text-[#92400E] dark:border-[#5C4400] dark:bg-[#332600] dark:text-[#FDD663]">
                            <strong>CUHK login required for paywalled full text:</strong> Run{' '}
                            <code className="rounded bg-white/80 px-1 py-0.5 font-mono text-[11px] dark:bg-[#131314]">
                                pnpm run auth:login
                            </code>{' '}
                            in your terminal, then refresh CUHK session in the sidebar.
                        </div>
                    )}

                    {remoteCandidate.paper.abstract && (
                        <div>
                            <h3 className="mb-1 text-[11px] font-semibold tracking-wider text-[#5F6368] uppercase dark:text-[#9AA0A6]">
                                Abstract
                            </h3>
                            <p className="max-h-56 overflow-y-auto rounded-xl border border-[#F1F5F9] bg-[#F9FAFB] p-2.5 text-[12px] leading-relaxed text-[#374151] dark:border-[#282A2C] dark:bg-[#131314] dark:text-[#C4C7C5]">
                                {remoteCandidate.paper.abstract}
                            </p>
                        </div>
                    )}

                    <div className="space-y-1.5 rounded-xl border border-[#F1F5F9] bg-[#FAFBFC] p-3 text-[12px] dark:border-[#282A2C] dark:bg-[#131314]">
                        <MetaRow label="Year" value={String(remoteCandidate.paper.year ?? '—')} />
                        <MetaRow label="Venue" value={remoteCandidate.paper.venue ?? '—'} />
                        <MetaRow
                            label="Publisher"
                            value={remoteCandidate.paper.publisher ?? '—'}
                        />
                        <MetaRow
                            label="Source DB"
                            value={remoteCandidate.paper.sourceDatabase}
                        />
                        {remoteCandidate.paper.citationCount !== undefined && (
                            <MetaRow
                                label="Citations"
                                value={remoteCandidate.paper.citationCount.toLocaleString()}
                            />
                        )}
                        {remoteCandidate.paper.doi && (
                            <MetaRow label="DOI" value={remoteCandidate.paper.doi} mono />
                        )}
                        {remoteCandidate.paper.oaPdfUrl && (
                            <div className="flex items-start justify-between gap-2">
                                <span className="shrink-0 text-[#6B7280] dark:text-[#9AA0A6]">
                                    OA PDF
                                </span>
                                <a
                                    href={remoteCandidate.paper.oaPdfUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 truncate text-[#007B83] hover:underline dark:text-[#78D9EC]"
                                >
                                    Direct OA link
                                    <ExternalLink className="h-3 w-3 shrink-0" />
                                </a>
                            </div>
                        )}
                        <div className="flex items-start justify-between gap-2">
                            <span className="shrink-0 text-[#6B7280] dark:text-[#9AA0A6]">
                                Canonical
                            </span>
                            <a
                                href={remoteCandidate.paper.canonicalUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 truncate text-[#1A73E8] hover:underline dark:text-[#8AB4F8]"
                            >
                                Publisher page
                                <ExternalLink className="h-3 w-3 shrink-0" />
                            </a>
                        </div>
                    </div>
                </div>
            )}
        </aside>
    );
}

function MetaRow({
    label,
    value,
    mono = false,
}: {
    label: string;
    value: string;
    mono?: boolean;
}) {
    return (
        <div className="flex items-start justify-between gap-2">
            <span className="shrink-0 text-[#6B7280] dark:text-[#9AA0A6]">{label}</span>
            <span
                className={`text-right text-[#1F2937] dark:text-[#E3E3E3] ${mono ? 'font-mono text-[11px]' : ''}`}
                title={value}
            >
                {value}
            </span>
        </div>
    );
}
