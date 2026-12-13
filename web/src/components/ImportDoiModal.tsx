import { useMutation } from '@tanstack/react-query';
import { CloudDownload, Link2, Loader2, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { enqueueDownloadJob, formatAuthors, resolveRemoteTarget } from '../api/client';
import type { Discipline, DownloadJob, RemotePaperCandidate } from '../api/types';
import { AccessStrategyBadge, LocalStatusBadge } from './StatusBadge';

interface ImportDoiModalProps {
    onClose: () => void;
    onJobCreated: (job: DownloadJob) => void;
}

export function ImportDoiModal({ onClose, onJobCreated }: ImportDoiModalProps) {
    const [rawInput, setRawInput] = useState('');
    const [discipline, setDiscipline] = useState<string>('');
    const [authPreference, setAuthPreference] = useState<
        'auto' | 'open-access-only' | 'ezproxy'
    >('auto');
    const [intervalMinutes, setIntervalMinutes] = useState<number>(1);
    const [metadataOnly, setMetadataOnly] = useState(false);
    const [preview, setPreview] = useState<RemotePaperCandidate | null>(null);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const lines = rawInput
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);

    const resolveMutation = useMutation({
        mutationFn: async () => {
            const first = lines[0];
            if (!first) throw new Error('Enter a DOI or URL first.');
            const isUrl = /^https?:\/\//i.test(first);
            return resolveRemoteTarget({
                ...(isUrl ? { url: first } : { doi: first }),
                discipline: (discipline || undefined) as Discipline | undefined,
            });
        },
        onSuccess: (res) => {
            setPreview(res.candidate);
            setErrorMsg(null);
        },
        onError: (err: Error) => {
            setPreview(null);
            setErrorMsg(err.message);
        },
    });

    const enqueueMutation = useMutation({
        mutationFn: async () => {
            if (lines.length === 0) throw new Error('Paste at least one DOI or URL.');
            const targets =
                lines.length === 1 && preview
                    ? [
                          {
                              paper: preview.paper,
                              discipline: (discipline || undefined) as Discipline | undefined,
                          },
                      ]
                    : lines.map((line) => {
                          const isUrl = /^https?:\/\//i.test(line);
                          return {
                              ...(isUrl ? { url: line } : { doi: line }),
                              discipline: (discipline || undefined) as Discipline | undefined,
                          };
                      });

            return enqueueDownloadJob({
                targets,
                authPreference,
                intervalMinutes: targets.length > 1 ? intervalMinutes : 0,
                jitter: true,
                metadataOnly,
            });
        },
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
                className="w-full max-w-xl rounded-2xl border border-[#E5E7EB] bg-white shadow-2xl dark:border-[#333639] dark:bg-[#1E1F20]"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-3.5 dark:border-[#333639]">
                    <div className="flex items-center gap-2">
                        <Link2 className="h-4 w-4 text-[#1A73E8] dark:text-[#8AB4F8]" />
                        <h2 className="text-[14.5px] font-semibold text-[#111827] dark:text-[#E3E3E3]">
                            Import by DOI or URL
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
                    <div>
                        <label className="mb-1.5 block font-medium text-[#374151] dark:text-[#C4C7C5]">
                            DOIs or Article URLs (one per line)
                        </label>
                        <textarea
                            rows={4}
                            value={rawInput}
                            onChange={(e) => {
                                setRawInput(e.target.value);
                                setPreview(null);
                                setErrorMsg(null);
                            }}
                            placeholder={
                                '10.1017/S0003598X0004905X\nhttps://www.cambridge.org/core/journals/...\nhttps://zenodo.org/records/...'
                            }
                            className="w-full rounded-xl border border-[#D1D5DB] bg-white p-3 font-mono text-[12px] text-[#111827] focus:border-[#1A73E8] focus:outline-none dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3] dark:focus:border-[#8AB4F8]"
                        />
                        {lines.length === 1 && (
                            <div className="mt-2 flex justify-end">
                                <button
                                    type="button"
                                    onClick={() => resolveMutation.mutate()}
                                    disabled={resolveMutation.isPending}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#DADCE0] px-2.5 py-1 text-[12px] font-medium text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-50 dark:border-[#333639] dark:text-[#E3E3E3] dark:hover:bg-[#282A2C]"
                                >
                                    {resolveMutation.isPending ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                        <Search className="h-3.5 w-3.5 text-[#1A73E8] dark:text-[#8AB4F8]" />
                                    )}
                                    Preview Metadata
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Preview Card */}
                    {preview && (
                        <div className="rounded-xl border border-[#C2D7F8] bg-[#F8FAFD] p-3.5 dark:border-[#1A355E] dark:bg-[#131314]">
                            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                                <LocalStatusBadge status={preview.localStatus} />
                                <AccessStrategyBadge
                                    strategy={preview.accessStrategy}
                                    blocked={Boolean(preview.blockedReason)}
                                />
                            </div>
                            <div className="font-serif text-[13.5px] font-semibold text-[#111827] dark:text-[#E3E3E3]">
                                {preview.paper.title}
                            </div>
                            <div className="mt-0.5 text-[11.5px] text-[#5F6368] dark:text-[#9AA0A6]">
                                {formatAuthors(preview.paper.authors)}
                                {preview.paper.year ? ` (${preview.paper.year})` : ''}
                                {preview.paper.publisher ? ` · ${preview.paper.publisher}` : ''}
                            </div>
                        </div>
                    )}

                    {/* Options */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                            <label className="mb-1 block text-[11.5px] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                                Access Mode
                            </label>
                            <select
                                value={authPreference}
                                onChange={(e) =>
                                    setAuthPreference(
                                        e.target.value as 'auto' | 'open-access-only' | 'ezproxy',
                                    )
                                }
                                className="w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-[12.5px] text-[#111827] dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                            >
                                <option value="auto">Auto (Free OA first, then CUHK)</option>
                                <option value="open-access-only">
                                    Free Open-Access Only (Zero Login)
                                </option>
                                <option value="ezproxy">CUHK EZproxy</option>
                            </select>
                        </div>

                        <div>
                            <label className="mb-1 block text-[11.5px] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                                Discipline Folder
                            </label>
                            <select
                                value={discipline}
                                onChange={(e) => setDiscipline(e.target.value)}
                                className="w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-[12.5px] text-[#111827] dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                            >
                                <option value="">Auto-detect</option>
                                <option value="history">History</option>
                                <option value="archaeology">Archaeology</option>
                                <option value="philosophy">Philosophy</option>
                                <option value="humanities">Humanities</option>
                            </select>
                        </div>
                    </div>

                    {lines.length > 1 && (
                        <div>
                            <label className="mb-1 block text-[11.5px] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                                Anti-Bot Pacing ({lines.length} papers)
                            </label>
                            <div className="flex flex-wrap gap-2">
                                {[0, 1, 5, 10].map((mins) => (
                                    <button
                                        key={mins}
                                        type="button"
                                        onClick={() => setIntervalMinutes(mins)}
                                        className={`rounded-full border px-3 py-1 text-[12px] font-medium transition ${
                                            intervalMinutes === mins
                                                ? 'border-[#1A73E8] bg-[#E8F0FE] text-[#1557B0] dark:border-[#8AB4F8] dark:bg-[#1A355E] dark:text-[#8AB4F8]'
                                                : 'border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F9FAFB] dark:border-[#333639] dark:bg-[#131314] dark:text-[#9AA0A6] dark:hover:bg-[#282A2C]'
                                        }`}
                                    >
                                        {mins === 0 ? 'Instant (OA only)' : `${mins} min / paper`}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    <label className="flex items-center gap-2 text-[12px] text-[#4B5563] dark:text-[#C4C7C5]">
                        <input
                            type="checkbox"
                            checked={metadataOnly}
                            onChange={(e) => setMetadataOnly(e.target.checked)}
                            className="rounded border-[#D1D5DB]"
                        />
                        Save metadata to catalog only (do not download PDF)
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
                        disabled={lines.length === 0 || enqueueMutation.isPending}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#1A73E8] px-4 py-1.5 text-[12.5px] font-medium text-white shadow-2xs transition hover:bg-[#1557B0] disabled:opacity-50 dark:bg-[#8AB4F8] dark:text-[#131314] dark:hover:bg-[#A8C7FA]"
                    >
                        {enqueueMutation.isPending ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <CloudDownload className="h-3.5 w-3.5" />
                        )}
                        {lines.length > 1
                            ? `Queue ${lines.length} Papers`
                            : metadataOnly
                              ? 'Save Metadata'
                              : 'Download Paper'}
                    </button>
                </div>
            </div>
        </div>
    );
}
