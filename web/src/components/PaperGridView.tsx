import { BookOpen, FileText } from 'lucide-react';
import { formatAuthors, formatBytes } from '../api/client';
import type { LibraryPaper } from '../api/types';
import { DisciplineBadge, LocalStatusBadge, UploadedBadge } from './StatusBadge';

interface PaperGridViewProps {
    papers: LibraryPaper[];
    selectedId: string | null;
    onSelect: (paper: LibraryPaper) => void;
    onOpenReader: (paper: LibraryPaper) => void;
}

export function PaperGridView({
    papers,
    selectedId,
    onSelect,
    onOpenReader,
}: PaperGridViewProps) {
    if (papers.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-20 text-center">
                <FileText className="mb-3 h-10 w-10 text-[#CBD5E1] dark:text-[#3C4043]" />
                <p className="text-[14px] font-medium text-[#374151] dark:text-[#E3E3E3]">
                    No papers found
                </p>
            </div>
        );
    }

    return (
        <div className="grid grid-cols-1 gap-3.5 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {papers.map((paper) => {
                const isSelected = paper.id === selectedId;
                const m = paper.metadata;
                return (
                    <div
                        key={paper.id}
                        onClick={() => onSelect(paper)}
                        onDoubleClick={() => onOpenReader(paper)}
                        className={`group flex cursor-pointer flex-col justify-between rounded-2xl border p-3.5 transition ${
                            isSelected
                                ? 'border-[#1A73E8] bg-[#E8F0FE]/45 shadow-xs dark:border-[#8AB4F8] dark:bg-[#1A355E]/40'
                                : 'border-[#E5E7EB] bg-white hover:border-[#CBD5E1] hover:shadow-xs dark:border-[#333639] dark:bg-[#1E1F20] dark:hover:border-[#5F6368]'
                        }`}
                    >
                        {/* Minimalist academic paper preview sheet */}
                        <div className="mb-3 flex h-36 flex-col justify-between rounded-xl border border-[#F1F5F9] bg-[#FAFBFC] p-3 dark:border-[#282A2C] dark:bg-[#131314]">
                            <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-[10.5px] font-medium tracking-wider text-[#6B7280] uppercase dark:text-[#9AA0A6]">
                                    {m.venue || m.publisher || 'Academic Paper'}
                                </span>
                                <span className="shrink-0 text-[11px] font-semibold text-[#4B5563] dark:text-[#C4C7C5]">
                                    {m.year ?? 'n.d.'}
                                </span>
                            </div>

                            <h3 className="line-clamp-3 font-serif text-[13.5px] leading-snug font-semibold text-[#111827] dark:text-[#E3E3E3]">
                                {m.title}
                            </h3>

                            <div className="flex items-center justify-between text-[11px] text-[#6B7280] dark:text-[#9AA0A6]">
                                <span className="truncate">{formatAuthors(m.authors)}</span>
                                {paper.availability.pageCount && (
                                    <span className="shrink-0 pl-2">
                                        {paper.availability.pageCount} pp.
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* Card footer */}
                        <div className="flex items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1">
                                <LocalStatusBadge status={paper.localStatus} />
                                {paper.isUserUploaded && <UploadedBadge />}
                                <DisciplineBadge discipline={m.discipline} />
                            </div>
                            <div className="flex items-center gap-1.5">
                                <span className="text-[11px] text-[#6B7280] dark:text-[#9AA0A6]">
                                    {formatBytes(paper.availability.pdfByteSize)}
                                </span>
                                {paper.availability.hasPdf && (
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onOpenReader(paper);
                                        }}
                                        title="Open PDF"
                                        className="rounded-lg p-1 text-[#1A73E8] opacity-80 hover:bg-[#E8F0FE] group-hover:opacity-100 dark:text-[#8AB4F8] dark:hover:bg-[#1A355E]"
                                    >
                                        <BookOpen className="h-3.5 w-3.5" />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                );
            })}
        </div>
    );
}
