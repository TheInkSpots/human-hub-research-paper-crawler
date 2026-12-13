import { useQuery } from '@tanstack/react-query';
import {
    Check,
    Contrast,
    Copy,
    Download,
    ExternalLink,
    FileCode2,
    FileText,
    Loader2,
    Quote,
    X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
    fetchPaperDetail,
    fetchPaperMarkdown,
    fetchPaperText,
    formatAuthors,
    getPdfUrl,
} from '../api/client';
import type { LibraryPaper } from '../api/types';

type ReaderTab = 'pdf' | 'text' | 'markdown' | 'bibtex';

interface PdfReaderModalProps {
    paper: LibraryPaper;
    onClose: () => void;
}

export function PdfReaderModal({ paper, onClose }: PdfReaderModalProps) {
    const defaultTab: ReaderTab = paper.availability.hasPdf
        ? 'pdf'
        : paper.availability.hasMarkdown
          ? 'markdown'
          : paper.availability.hasText
            ? 'text'
            : 'bibtex';

    const [activeTab, setActiveTab] = useState<ReaderTab>(defaultTab);
    const [copied, setCopied] = useState(false);
    const [invertPdf, setInvertPdf] = useState(false);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const textQuery = useQuery({
        queryKey: ['paper-text', paper.id],
        queryFn: () => fetchPaperText(paper.id),
        enabled: activeTab === 'text' && paper.availability.hasText,
    });

    const markdownQuery = useQuery({
        queryKey: ['paper-markdown', paper.id],
        queryFn: () => fetchPaperMarkdown(paper.id),
        enabled: activeTab === 'markdown' && paper.availability.hasMarkdown,
    });

    const detailQuery = useQuery({
        queryKey: ['paper-detail', paper.id],
        queryFn: () => fetchPaperDetail(paper.id),
        enabled: activeTab === 'bibtex',
    });

    const copyContent = async (content: string) => {
        try {
            await navigator.clipboard.writeText(content);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
        } catch {
            // ignore clipboard failure
        }
    };

    const tabs: Array<{ id: ReaderTab; label: string; enabled: boolean }> = [
        { id: 'pdf', label: 'PDF', enabled: paper.availability.hasPdf },
        { id: 'text', label: 'Extracted Text', enabled: paper.availability.hasText },
        { id: 'markdown', label: 'Markdown', enabled: paper.availability.hasMarkdown },
        { id: 'bibtex', label: 'BibTeX', enabled: true },
    ];

    return (
        <div
            className="fixed inset-0 z-50 flex flex-col bg-black/65 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
        >
            {/* Top Reader Bar */}
            <div className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-white/10 bg-[#1F2937] px-4 text-white dark:bg-[#131314]">
                <div className="min-w-0 flex-1">
                    <h2 className="truncate text-[14px] font-medium text-white">
                        {paper.metadata.title}
                    </h2>
                    <p className="truncate text-[11.5px] text-white/65">
                        {formatAuthors(paper.metadata.authors)}
                        {paper.metadata.year ? ` (${paper.metadata.year})` : ''}
                        {paper.metadata.venue ? ` · ${paper.metadata.venue}` : ''}
                    </p>
                </div>

                {/* Format Switcher Tabs */}
                <div className="flex shrink-0 items-center rounded-full bg-white/10 p-0.5 text-[12px]">
                    {tabs
                        .filter((t) => t.enabled)
                        .map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveTab(tab.id)}
                                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium transition ${
                                    activeTab === tab.id
                                        ? 'bg-white text-[#1F2937]'
                                        : 'text-white/80 hover:text-white'
                                }`}
                            >
                                {tab.id === 'pdf' && <FileText className="h-3.5 w-3.5" />}
                                {tab.id === 'markdown' && <FileCode2 className="h-3.5 w-3.5" />}
                                {tab.id === 'bibtex' && <Quote className="h-3.5 w-3.5" />}
                                {tab.label}
                            </button>
                        ))}
                </div>

                {/* Utility Actions */}
                <div className="flex shrink-0 items-center gap-1.5">
                    {activeTab === 'pdf' && paper.availability.hasPdf && (
                        <button
                            type="button"
                            onClick={() => setInvertPdf((v) => !v)}
                            title="Toggle night-reading PDF color inversion"
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition ${
                                invertPdf
                                    ? 'bg-[#8AB4F8] text-[#131314]'
                                    : 'bg-white/10 text-white/85 hover:bg-white/20'
                            }`}
                        >
                            <Contrast className="h-3.5 w-3.5" />
                            Invert PDF
                        </button>
                    )}
                    {paper.availability.hasPdf && (
                        <>
                            <a
                                href={getPdfUrl(paper.id, false)}
                                target="_blank"
                                rel="noreferrer"
                                title="Open PDF in new browser tab"
                                className="rounded-lg p-2 text-white/80 transition hover:bg-white/10 hover:text-white"
                            >
                                <ExternalLink className="h-4 w-4" />
                            </a>
                            <a
                                href={getPdfUrl(paper.id, true)}
                                title="Download PDF"
                                className="rounded-lg p-2 text-white/80 transition hover:bg-white/10 hover:text-white"
                            >
                                <Download className="h-4 w-4" />
                            </a>
                        </>
                    )}
                    <button
                        type="button"
                        onClick={onClose}
                        title="Close (Esc)"
                        className="rounded-lg p-2 text-white/80 transition hover:bg-white/10 hover:text-white"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>
            </div>

            {/* Reader Content Body */}
            <div className="min-h-0 flex-1 overflow-hidden bg-[#F8FAFC] dark:bg-[#131314]">
                {activeTab === 'pdf' && paper.availability.hasPdf && (
                    <iframe
                        src={getPdfUrl(paper.id, false)}
                        title={paper.metadata.title}
                        className={`h-full w-full border-0 bg-[#525659] transition ${
                            invertPdf ? 'invert hue-rotate-180' : ''
                        }`}
                    />
                )}

                {activeTab === 'text' && (
                    <div className="mx-auto h-full max-w-4xl overflow-y-auto bg-white p-8 shadow-xs dark:bg-[#1E1F20]">
                        {textQuery.isLoading ? (
                            <div className="flex items-center justify-center py-20 text-[#5F6368] dark:text-[#9AA0A6]">
                                <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                                Loading extracted text...
                            </div>
                        ) : textQuery.error ? (
                            <p className="text-[13px] text-[#C5221F] dark:text-[#F28B82]">
                                {(textQuery.error as Error).message}
                            </p>
                        ) : (
                            <>
                                <div className="mb-4 flex justify-end">
                                    <button
                                        type="button"
                                        onClick={() => copyContent(textQuery.data ?? '')}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#DADCE0] px-3 py-1.5 text-[12px] font-medium text-[#374151] hover:bg-[#F3F4F6] dark:border-[#333639] dark:text-[#E3E3E3] dark:hover:bg-[#282A2C]"
                                    >
                                        {copied ? (
                                            <Check className="h-3.5 w-3.5 text-[#137333] dark:text-[#81C995]" />
                                        ) : (
                                            <Copy className="h-3.5 w-3.5" />
                                        )}
                                        {copied ? 'Copied' : 'Copy Text'}
                                    </button>
                                </div>
                                <pre className="font-serif text-[14px] leading-relaxed whitespace-pre-wrap text-[#1F2937] dark:text-[#E3E3E3]">
                                    {textQuery.data}
                                </pre>
                            </>
                        )}
                    </div>
                )}

                {activeTab === 'markdown' && (
                    <div className="mx-auto h-full max-w-4xl overflow-y-auto bg-white p-8 shadow-xs dark:bg-[#1E1F20]">
                        {markdownQuery.isLoading ? (
                            <div className="flex items-center justify-center py-20 text-[#5F6368] dark:text-[#9AA0A6]">
                                <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                                Loading Markdown full text...
                            </div>
                        ) : markdownQuery.error ? (
                            <p className="text-[13px] text-[#C5221F] dark:text-[#F28B82]">
                                {(markdownQuery.error as Error).message}
                            </p>
                        ) : (
                            <pre className="font-serif text-[14px] leading-relaxed whitespace-pre-wrap text-[#1F2937] dark:text-[#E3E3E3]">
                                {markdownQuery.data}
                            </pre>
                        )}
                    </div>
                )}

                {activeTab === 'bibtex' && (
                    <div className="mx-auto h-full max-w-3xl overflow-y-auto p-8">
                        <div className="rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-xs dark:border-[#333639] dark:bg-[#1E1F20]">
                            <div className="mb-3 flex items-center justify-between">
                                <h3 className="text-[13.5px] font-semibold text-[#1F2937] dark:text-[#E3E3E3]">
                                    BibTeX Citation
                                </h3>
                                <button
                                    type="button"
                                    onClick={() => copyContent(detailQuery.data?.bibtex ?? '')}
                                    disabled={!detailQuery.data?.bibtex}
                                    className="inline-flex items-center gap-1.5 rounded-full bg-[#1A73E8] px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#1557B0] disabled:opacity-50 dark:bg-[#8AB4F8] dark:text-[#131314] dark:hover:bg-[#A8C7FA]"
                                >
                                    {copied ? (
                                        <Check className="h-3.5 w-3.5" />
                                    ) : (
                                        <Copy className="h-3.5 w-3.5" />
                                    )}
                                    {copied ? 'Copied BibTeX' : 'Copy BibTeX'}
                                </button>
                            </div>
                            {detailQuery.isLoading ? (
                                <div className="py-10 text-center text-[13px] text-[#5F6368] dark:text-[#9AA0A6]">
                                    Generating citation...
                                </div>
                            ) : (
                                <pre className="overflow-x-auto rounded-xl bg-[#F8FAFC] p-4 font-mono text-[12.5px] leading-relaxed text-[#1F2937] dark:bg-[#131314] dark:text-[#E3E3E3]">
                                    {detailQuery.data?.bibtex}
                                </pre>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
