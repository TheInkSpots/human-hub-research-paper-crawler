import { BookOpen, Download, ExternalLink, FileText } from 'lucide-react';
import { formatAuthors, formatBytes, getPdfUrl } from '../api/client';
import type { LibraryPaper } from '../api/types';
import { DisciplineBadge, LocalStatusBadge, UploadedBadge } from './StatusBadge';

interface PaperListViewProps {
    papers: LibraryPaper[];
    selectedId: string | null;
    onSelect: (paper: LibraryPaper) => void;
    onOpenReader: (paper: LibraryPaper) => void;
}

export function PaperListView({
    papers,
    selectedId,
    onSelect,
    onOpenReader,
}: PaperListViewProps) {
    if (papers.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-20 text-center">
                <FileText className="mb-3 h-10 w-10 text-[#CBD5E1] dark:text-[#3C4043]" />
                <p className="text-[14px] font-medium text-[#374151] dark:text-[#E3E3E3]">
                    No matching papers in your library
                </p>
                <p className="mt-1 max-w-sm text-[12.5px] text-[#6B7280] dark:text-[#9AA0A6]">
                    Try adjusting your filters, click <strong>Upload PDF</strong> to add a local
                    paper, or switch to <strong>Online</strong> to search OpenAlex, Crossref, DOAJ,
                    and Zenodo.
                </p>
            </div>
        );
    }

    return (
        <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
                <thead>
                    <tr className="border-b border-[#E5E7EB] text-[11.5px] font-medium text-[#5F6368] dark:border-[#333639] dark:text-[#9AA0A6]">
                        <th className="py-2.5 pr-3 pl-4 font-medium">Title & Authors</th>
                        <th className="w-20 px-2 py-2.5 font-medium">Year</th>
                        <th className="hidden w-40 px-2 py-2.5 font-medium lg:table-cell">
                            Publisher / Venue
                        </th>
                        <th className="hidden w-24 px-2 py-2.5 font-medium md:table-cell">
                            Discipline
                        </th>
                        <th className="hidden w-20 px-2 py-2.5 text-right font-medium xl:table-cell">
                            Size
                        </th>
                        <th className="w-28 px-2 py-2.5 font-medium">Status</th>
                        <th className="w-24 py-2.5 pr-4 pl-2 text-right font-medium">Actions</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#282A2C]">
                    {papers.map((paper) => {
                        const isSelected = paper.id === selectedId;
                        const m = paper.metadata;
                        return (
                            <tr
                                key={paper.id}
                                onClick={() => onSelect(paper)}
                                onDoubleClick={() => onOpenReader(paper)}
                                className={`group cursor-pointer transition ${
                                    isSelected
                                        ? 'bg-[#E8F0FE]/70 dark:bg-[#1A355E]/50'
                                        : 'hover:bg-[#F8FAFC] dark:hover:bg-[#282A2C]/60'
                                }`}
                            >
                                <td className="py-2.5 pr-3 pl-4">
                                    <div className="flex items-start gap-2.5">
                                        <div
                                            className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                                                paper.availability.hasPdf
                                                    ? 'bg-[#FCE8E6] text-[#C5221F] dark:bg-[#3C1414] dark:text-[#F28B82]'
                                                    : 'bg-[#E8F0FE] text-[#1A73E8] dark:bg-[#1A355E] dark:text-[#8AB4F8]'
                                            }`}
                                        >
                                            <FileText className="h-3.5 w-3.5" />
                                        </div>
                                        <div className="min-w-0">
                                            <div className="line-clamp-1 text-[13.5px] font-medium text-[#1F2937] dark:text-[#E3E3E3]">
                                                {m.title}
                                            </div>
                                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-[#5F6368] dark:text-[#9AA0A6]">
                                                <span className="truncate">
                                                    {formatAuthors(m.authors)}
                                                </span>
                                                {m.citationCount !== undefined && (
                                                    <span className="text-[#9AA0A6] dark:text-[#80868B]">
                                                        · {m.citationCount} citations
                                                    </span>
                                                )}
                                            </div>
                                            {paper.snippets && paper.snippets.length > 0 && (
                                                <p className="mt-1 line-clamp-1 rounded bg-[#FFFBEB] px-1.5 py-0.5 text-[11px] text-[#78350F] dark:bg-[#332600] dark:text-[#FDD663]">
                                                    [{paper.snippets[0]!.source}]{' '}
                                                    {paper.snippets[0]!.text}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                </td>
                                <td className="px-2 py-2.5 text-[12.5px] text-[#4B5563] dark:text-[#C4C7C5]">
                                    {m.year ?? 'n.d.'}
                                </td>
                                <td className="hidden px-2 py-2.5 text-[12px] text-[#5F6368] lg:table-cell dark:text-[#9AA0A6]">
                                    <div className="line-clamp-1 font-medium text-[#374151] dark:text-[#E3E3E3]">
                                        {m.publisher ?? '—'}
                                    </div>
                                    {m.venue && (
                                        <div className="line-clamp-1 text-[11px] text-[#6B7280] dark:text-[#9AA0A6]">
                                            {m.venue}
                                        </div>
                                    )}
                                </td>
                                <td className="hidden px-2 py-2.5 md:table-cell">
                                    <DisciplineBadge discipline={m.discipline} />
                                </td>
                                <td className="hidden px-2 py-2.5 text-right text-[12px] text-[#5F6368] xl:table-cell dark:text-[#9AA0A6]">
                                    {formatBytes(paper.availability.pdfByteSize)}
                                </td>
                                <td className="px-2 py-2.5">
                                    <div className="flex flex-wrap items-center gap-1">
                                        <LocalStatusBadge status={paper.localStatus} />
                                        {paper.isUserUploaded && <UploadedBadge />}
                                    </div>
                                </td>
                                <td
                                    className="py-2.5 pr-4 pl-2 text-right"
                                    onClick={(e) => e.stopPropagation()}
                                >
                                    <div className="flex items-center justify-end gap-1 opacity-80 transition group-hover:opacity-100">
                                        {(paper.availability.hasPdf ||
                                            paper.availability.hasMarkdown ||
                                            paper.availability.hasText) && (
                                            <button
                                                type="button"
                                                onClick={() => onOpenReader(paper)}
                                                title="Read in browser"
                                                className="rounded-lg p-1.5 text-[#1A73E8] hover:bg-[#E8F0FE] dark:text-[#8AB4F8] dark:hover:bg-[#1A355E]"
                                            >
                                                <BookOpen className="h-3.5 w-3.5" />
                                            </button>
                                        )}
                                        {paper.availability.hasPdf && (
                                            <a
                                                href={getPdfUrl(paper.id, true)}
                                                title="Save PDF file"
                                                className="rounded-lg p-1.5 text-[#5F6368] hover:bg-[#E5E7EB] dark:text-[#9AA0A6] dark:hover:bg-[#333639]"
                                            >
                                                <Download className="h-3.5 w-3.5" />
                                            </a>
                                        )}
                                        {m.canonicalUrl && !m.canonicalUrl.startsWith('https://local.human-hub/') && (
                                            <a
                                                href={m.canonicalUrl}
                                                target="_blank"
                                                rel="noreferrer"
                                                title="Open source URL"
                                                className="rounded-lg p-1.5 text-[#5F6368] hover:bg-[#E5E7EB] dark:text-[#9AA0A6] dark:hover:bg-[#333639]"
                                            >
                                                <ExternalLink className="h-3.5 w-3.5" />
                                            </a>
                                        )}
                                    </div>
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}
