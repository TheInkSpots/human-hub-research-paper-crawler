import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
    AlertTriangle,
    BookOpen,
    CheckCircle2,
    FileUp,
    Loader2,
    Search,
    Sparkles,
    Upload,
    X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
    formatBytes,
    inspectUploadPdf,
    resolveRemoteTarget,
    uploadPaper,
} from '../api/client';
import type {
    Author,
    Discipline,
    LibraryPaper,
    LibrarySummary,
    UploadInspectResponse,
} from '../api/types';

interface UploadPaperModalProps {
    initialFile?: File | null;
    summary?: LibrarySummary;
    onClose: () => void;
    onUploaded: (paper: LibraryPaper) => void;
    onOpenExisting: (paperId: string) => void;
}

function parseAuthorsInput(raw: string): Author[] {
    return raw
        .split(/[;\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((name) => ({ name }));
}

function formatAuthorsForInput(authors?: Author[]): string {
    if (!authors || authors.length === 0) return '';
    return authors.map((a) => a.name).join(', ');
}

function titleFromFilename(filename: string): string {
    return filename
        .replace(/\.pdf$/i, '')
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function UploadPaperModal({
    initialFile,
    summary,
    onClose,
    onUploaded,
    onOpenExisting,
}: UploadPaperModalProps) {
    const queryClient = useQueryClient();
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [file, setFile] = useState<File | null>(initialFile ?? null);
    const [dragOver, setDragOver] = useState(false);
    const [inspection, setInspection] = useState<UploadInspectResponse | null>(null);
    const [inspecting, setInspecting] = useState(false);
    const [inspectError, setInspectError] = useState<string | null>(null);

    // Metadata form state
    const [title, setTitle] = useState('');
    const [authorsRaw, setAuthorsRaw] = useState('');
    const [year, setYear] = useState('');
    const [discipline, setDiscipline] = useState<Discipline>('humanities');
    const [publisher, setPublisher] = useState('');
    const [venue, setVenue] = useState('');
    const [doi, setDoi] = useState('');
    const [keywordsRaw, setKeywordsRaw] = useState('');
    const [abstract, setAbstract] = useState('');
    const [overwriteDuplicate, setOverwriteDuplicate] = useState(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [duplicateConflictId, setDuplicateConflictId] = useState<string | null>(null);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const applySuggestedMetadata = useCallback(
        (suggested: UploadInspectResponse['suggested'], fallbackName?: string) => {
            if (suggested.title) setTitle(suggested.title);
            else if (fallbackName) setTitle((prev) => prev || titleFromFilename(fallbackName));

            if (suggested.authors && suggested.authors.length > 0) {
                setAuthorsRaw(formatAuthorsForInput(suggested.authors));
            }
            if (suggested.year) setYear(String(suggested.year));
            if (suggested.discipline) setDiscipline(suggested.discipline);
            if (suggested.publisher) setPublisher(suggested.publisher);
            if (suggested.venue) setVenue(suggested.venue);
            if (suggested.doi) setDoi(suggested.doi);
            if (suggested.keywords && suggested.keywords.length > 0) {
                setKeywordsRaw(suggested.keywords.join(', '));
            }
            if (suggested.abstract) setAbstract(suggested.abstract);
        },
        [],
    );

    const handleSelectFile = useCallback(
        async (picked: File) => {
            setFile(picked);
            setInspectError(null);
            setSubmitError(null);
            setDuplicateConflictId(null);
            setOverwriteDuplicate(false);
            setInspection(null);
            setTitle((prev) => prev || titleFromFilename(picked.name));

            setInspecting(true);
            try {
                const res = await inspectUploadPdf(picked);
                setInspection(res);
                applySuggestedMetadata(res.suggested, picked.name);
            } catch (err) {
                setInspectError(
                    err instanceof Error ? err.message : 'Failed to inspect PDF file.',
                );
            } finally {
                setInspecting(false);
            }
        },
        [applySuggestedMetadata],
    );

    // Auto-inspect initialFile if dragged directly onto the app window
    useEffect(() => {
        if (initialFile) {
            void handleSelectFile(initialFile);
        }
    }, [initialFile, handleSelectFile]);

    const doiLookupMutation = useMutation({
        mutationFn: async () => {
            const cleanDoi = doi.trim();
            if (!cleanDoi) throw new Error('Enter a DOI to look up.');
            return resolveRemoteTarget({ doi: cleanDoi, discipline });
        },
        onSuccess: ({ candidate }) => {
            const p = candidate.paper;
            if (p.title) setTitle(p.title);
            if (p.authors?.length) setAuthorsRaw(formatAuthorsForInput(p.authors));
            if (p.year) setYear(String(p.year));
            if (p.discipline) setDiscipline(p.discipline);
            if (p.publisher) setPublisher(p.publisher);
            if (p.venue) setVenue(p.venue);
            if (p.doi) setDoi(p.doi);
            if (p.keywords?.length) setKeywordsRaw(p.keywords.join(', '));
            if (p.abstract) setAbstract(p.abstract);
            setSubmitError(null);
        },
        onError: (err: Error) => {
            setSubmitError(`DOI lookup failed: ${err.message}`);
        },
    });

    const uploadMutation = useMutation({
        mutationFn: async () => {
            if (!file) throw new Error('Please choose a PDF file to upload.');
            const cleanTitle = title.trim();
            if (!cleanTitle) throw new Error('Paper title is required.');

            const parsedYear = year.trim() ? Number(year.trim()) : undefined;
            if (
                parsedYear !== undefined &&
                (!Number.isInteger(parsedYear) || parsedYear < 1400 || parsedYear > 2100)
            ) {
                throw new Error('Year must be a valid 4-digit year (1400–2100).');
            }

            const keywords = keywordsRaw
                .split(',')
                .map((k) => k.trim())
                .filter(Boolean);

            return uploadPaper(file, {
                title: cleanTitle,
                authors: parseAuthorsInput(authorsRaw),
                year: parsedYear,
                discipline,
                publisher: publisher.trim() || undefined,
                venue: venue.trim() || undefined,
                doi: doi.trim() || undefined,
                abstract: abstract.trim() || undefined,
                keywords,
                overwriteDuplicate,
            });
        },
        onSuccess: (res) => {
            void queryClient.invalidateQueries({ queryKey: ['library'] });
            void queryClient.invalidateQueries({ queryKey: ['library-summary'] });
            onUploaded(res.paper);
            onClose();
        },
        onError: (err: Error & { status?: number; existingPaperId?: string }) => {
            setSubmitError(err.message);
            if (err.status === 409 && err.existingPaperId) {
                setDuplicateConflictId(err.existingPaperId);
            }
        },
    });

    const duplicateHit = inspection?.duplicateOf;

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]"
            onClick={onClose}
        >
            <div
                className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-2xl dark:border-[#333639] dark:bg-[#1E1F20]"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex shrink-0 items-center justify-between border-b border-[#E5E7EB] px-5 py-3.5 dark:border-[#333639]">
                    <div className="flex items-center gap-2">
                        <Upload className="h-4 w-4 text-[#1A73E8] dark:text-[#8AB4F8]" />
                        <h2 className="text-[14.5px] font-semibold text-[#111827] dark:text-[#E3E3E3]">
                            Upload PDF Paper & Metadata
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

                {/* Scrollable Body */}
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-[12.5px]">
                    {/* Dropzone */}
                    <div
                        onDragOver={(e) => {
                            e.preventDefault();
                            setDragOver(true);
                        }}
                        onDragLeave={() => setDragOver(false)}
                        onDrop={(e) => {
                            e.preventDefault();
                            setDragOver(false);
                            const dropped = e.dataTransfer.files?.[0];
                            if (dropped) void handleSelectFile(dropped);
                        }}
                        onClick={() => fileInputRef.current?.click()}
                        className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-5 text-center transition ${
                            dragOver
                                ? 'border-[#1A73E8] bg-[#E8F0FE]/60 dark:border-[#8AB4F8] dark:bg-[#1A355E]/40'
                                : file
                                  ? 'border-[#137333]/50 bg-[#E6F4EA]/40 dark:border-[#81C995]/40 dark:bg-[#0D3B22]/30'
                                  : 'border-[#D1D5DB] bg-[#F8FAFD] hover:border-[#1A73E8] dark:border-[#3C4043] dark:bg-[#131314] dark:hover:border-[#8AB4F8]'
                        }`}
                    >
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="application/pdf,.pdf"
                            className="hidden"
                            onChange={(e) => {
                                const picked = e.target.files?.[0];
                                if (picked) void handleSelectFile(picked);
                            }}
                        />

                        {inspecting ? (
                            <div className="flex items-center gap-2 text-[#1A73E8] dark:text-[#8AB4F8]">
                                <Loader2 className="h-5 w-5 animate-spin" />
                                <span className="font-medium">
                                    Inspecting PDF, hashing & auto-detecting DOI...
                                </span>
                            </div>
                        ) : file ? (
                            <div className="space-y-1">
                                <div className="flex items-center justify-center gap-1.5 font-medium text-[#137333] dark:text-[#81C995]">
                                    <CheckCircle2 className="h-4 w-4" />
                                    <span className="max-w-md truncate">{file.name}</span>
                                </div>
                                <div className="flex flex-wrap items-center justify-center gap-2 text-[11.5px] text-[#5F6368] dark:text-[#9AA0A6]">
                                    <span>{formatBytes(inspection?.byteSize ?? file.size)}</span>
                                    {inspection?.pageCount && (
                                        <span>· {inspection.pageCount} pages</span>
                                    )}
                                    {inspection?.needsOcr && (
                                        <span className="rounded-full bg-[#FEF7E0] px-2 py-0.5 text-[10.5px] font-medium text-[#B06000] dark:bg-[#3F2E00] dark:text-[#FDD663]">
                                            Scanned (Needs OCR)
                                        </span>
                                    )}
                                    {inspection?.detectedDoi && (
                                        <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F0FE] px-2 py-0.5 text-[10.5px] font-medium text-[#1557B0] dark:bg-[#1A355E] dark:text-[#8AB4F8]">
                                            <Sparkles className="h-3 w-3" />
                                            DOI auto-filled
                                        </span>
                                    )}
                                </div>
                                <p className="text-[11px] text-[#6B7280] dark:text-[#9AA0A6]">
                                    Click or drop another PDF to replace
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-1">
                                <FileUp className="mx-auto h-7 w-7 text-[#1A73E8] dark:text-[#8AB4F8]" />
                                <p className="font-medium text-[#1F2937] dark:text-[#E3E3E3]">
                                    Drop a PDF here, or click to browse
                                </p>
                                <p className="text-[11.5px] text-[#6B7280] dark:text-[#9AA0A6]">
                                    Automatically extracts text for full-text search & prefills
                                    metadata if a DOI is found
                                </p>
                            </div>
                        )}
                    </div>

                    {inspectError && (
                        <div className="rounded-xl border border-[#F5C2C7] bg-[#FCE8E6] px-3 py-2 text-[12px] text-[#C5221F] dark:border-[#5C1A1B] dark:bg-[#3C1414] dark:text-[#F28B82]">
                            {inspectError}
                        </div>
                    )}

                    {/* Duplicate Detection Banner */}
                    {duplicateHit && (
                        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-[12px] text-[#92400E] dark:border-[#5C4400] dark:bg-[#332600] dark:text-[#FDD663]">
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-start gap-2">
                                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                                    <div>
                                        <div className="font-semibold">
                                            Duplicate PDF detected in your library
                                        </div>
                                        <div className="mt-0.5 opacity-90">
                                            Matches &ldquo;{duplicateHit.title}&rdquo; (same SHA-256
                                            content hash).
                                        </div>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        onClose();
                                        onOpenExisting(duplicateHit.paperId);
                                    }}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11.5px] font-medium text-[#92400E] shadow-2xs hover:bg-[#FEF3C7] dark:bg-[#1E1F20] dark:text-[#FDD663] dark:hover:bg-[#282A2C]"
                                >
                                    <BookOpen className="h-3 w-3" />
                                    Open Existing
                                </button>
                            </div>
                            <label className="mt-2 flex items-center gap-1.5 text-[11.5px]">
                                <input
                                    type="checkbox"
                                    checked={overwriteDuplicate}
                                    onChange={(e) => setOverwriteDuplicate(e.target.checked)}
                                    className="rounded border-[#D1D5DB]"
                                />
                                Upload anyway as a separate record
                            </label>
                        </div>
                    )}

                    {/* Metadata Form */}
                    <div className="space-y-3">
                        <div>
                            <label className="mb-1 block text-[11.5px] font-medium text-[#374151] dark:text-[#C4C7C5]">
                                Title <span className="text-[#C5221F] dark:text-[#F28B82]">*</span>
                            </label>
                            <input
                                type="text"
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                placeholder="Full title of the paper or book chapter"
                                className="w-full rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-[13px] text-[#111827] focus:border-[#1A73E8] focus:outline-none dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3] dark:focus:border-[#8AB4F8]"
                            />
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div className="sm:col-span-2">
                                <label className="mb-1 block text-[11.5px] font-medium text-[#374151] dark:text-[#C4C7C5]">
                                    Authors (comma or semicolon separated)
                                </label>
                                <input
                                    type="text"
                                    value={authorsRaw}
                                    onChange={(e) => setAuthorsRaw(e.target.value)}
                                    placeholder="e.g. Martha Nussbaum, Julia Annas"
                                    className="w-full rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-[12.5px] text-[#111827] focus:border-[#1A73E8] focus:outline-none dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                                />
                            </div>
                            <div>
                                <label className="mb-1 block text-[11.5px] font-medium text-[#374151] dark:text-[#C4C7C5]">
                                    Year
                                </label>
                                <input
                                    type="number"
                                    value={year}
                                    onChange={(e) => setYear(e.target.value)}
                                    placeholder="e.g. 2024"
                                    min={1400}
                                    max={2100}
                                    className="w-full rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-[12.5px] text-[#111827] focus:border-[#1A73E8] focus:outline-none dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div>
                                <label className="mb-1 block text-[11.5px] font-medium text-[#374151] dark:text-[#C4C7C5]">
                                    Discipline
                                </label>
                                <select
                                    value={discipline}
                                    onChange={(e) => setDiscipline(e.target.value as Discipline)}
                                    className="w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-[12.5px] text-[#111827] focus:border-[#1A73E8] focus:outline-none dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                                >
                                    <option value="history">History</option>
                                    <option value="archaeology">Archaeology</option>
                                    <option value="philosophy">Philosophy</option>
                                    <option value="humanities">Humanities</option>
                                </select>
                            </div>
                            <div>
                                <label className="mb-1 block text-[11.5px] font-medium text-[#374151] dark:text-[#C4C7C5]">
                                    Publisher
                                </label>
                                <input
                                    type="text"
                                    list="upload-publishers-list"
                                    value={publisher}
                                    onChange={(e) => setPublisher(e.target.value)}
                                    placeholder="e.g. Oxford University Press"
                                    className="w-full rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-[12.5px] text-[#111827] focus:border-[#1A73E8] focus:outline-none dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                                />
                                <datalist id="upload-publishers-list">
                                    {(summary?.publishers ?? []).map((p) => (
                                        <option key={p.publisher} value={p.publisher} />
                                    ))}
                                </datalist>
                            </div>
                            <div>
                                <label className="mb-1 block text-[11.5px] font-medium text-[#374151] dark:text-[#C4C7C5]">
                                    Journal / Venue
                                </label>
                                <input
                                    type="text"
                                    value={venue}
                                    onChange={(e) => setVenue(e.target.value)}
                                    placeholder="e.g. Mind, Antiquity"
                                    className="w-full rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-[12.5px] text-[#111827] focus:border-[#1A73E8] focus:outline-none dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                                <label className="mb-1 block text-[11.5px] font-medium text-[#374151] dark:text-[#C4C7C5]">
                                    DOI (optional — auto-fills metadata)
                                </label>
                                <div className="flex gap-1.5">
                                    <input
                                        type="text"
                                        value={doi}
                                        onChange={(e) => setDoi(e.target.value)}
                                        placeholder="10.1093/..."
                                        className="w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 font-mono text-[12px] text-[#111827] focus:border-[#1A73E8] focus:outline-none dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => doiLookupMutation.mutate()}
                                        disabled={!doi.trim() || doiLookupMutation.isPending}
                                        title="Fetch metadata from Crossref / OpenAlex"
                                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-[11.5px] font-medium text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-50 dark:border-[#3C4043] dark:bg-[#282A2C] dark:text-[#E3E3E3] dark:hover:bg-[#333639]"
                                    >
                                        {doiLookupMutation.isPending ? (
                                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                            <Search className="h-3.5 w-3.5 text-[#1A73E8] dark:text-[#8AB4F8]" />
                                        )}
                                        Lookup
                                    </button>
                                </div>
                            </div>
                            <div>
                                <label className="mb-1 block text-[11.5px] font-medium text-[#374151] dark:text-[#C4C7C5]">
                                    Keywords (comma-separated)
                                </label>
                                <input
                                    type="text"
                                    value={keywordsRaw}
                                    onChange={(e) => setKeywordsRaw(e.target.value)}
                                    placeholder="e.g. Aristotle, phronesis, ethics"
                                    className="w-full rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-[12.5px] text-[#111827] focus:border-[#1A73E8] focus:outline-none dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                                />
                            </div>
                        </div>

                        <div>
                            <label className="mb-1 block text-[11.5px] font-medium text-[#374151] dark:text-[#C4C7C5]">
                                Abstract / Notes (optional)
                            </label>
                            <textarea
                                rows={3}
                                value={abstract}
                                onChange={(e) => setAbstract(e.target.value)}
                                placeholder="Short summary or personal research notes..."
                                className="w-full rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-[12.5px] text-[#111827] focus:border-[#1A73E8] focus:outline-none dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                            />
                        </div>
                    </div>

                    {submitError && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F5C2C7] bg-[#FCE8E6] px-3 py-2 text-[12px] text-[#C5221F] dark:border-[#5C1A1B] dark:bg-[#3C1414] dark:text-[#F28B82]">
                            <span>{submitError}</span>
                            {duplicateConflictId && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        onClose();
                                        onOpenExisting(duplicateConflictId);
                                    }}
                                    className="rounded-full bg-white px-2.5 py-0.5 text-[11.5px] font-medium text-[#C5221F] hover:bg-[#FEF2F2] dark:bg-[#1E1F20] dark:text-[#F28B82]"
                                >
                                    Open Existing
                                </button>
                            )}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[#E5E7EB] px-5 py-3 dark:border-[#333639]">
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-full px-4 py-1.5 text-[12.5px] font-medium text-[#5F6368] hover:bg-[#F3F4F6] dark:text-[#9AA0A6] dark:hover:bg-[#282A2C]"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={() => uploadMutation.mutate()}
                        disabled={!file || !title.trim() || inspecting || uploadMutation.isPending}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#1A73E8] px-4 py-1.5 text-[12.5px] font-medium text-white shadow-2xs transition hover:bg-[#1557B0] disabled:opacity-50 dark:bg-[#8AB4F8] dark:text-[#131314] dark:hover:bg-[#A8C7FA]"
                    >
                        {uploadMutation.isPending ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <Upload className="h-3.5 w-3.5" />
                        )}
                        {uploadMutation.isPending ? 'Uploading & Indexing...' : 'Save to Library'}
                    </button>
                </div>
            </div>
        </div>
    );
}
