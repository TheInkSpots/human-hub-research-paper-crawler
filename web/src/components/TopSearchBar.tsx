import {
    Info,
    LayoutGrid,
    List,
    Monitor,
    Moon,
    Search,
    SlidersHorizontal,
    Sun,
    X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
    DiscoverPresets,
    LibrarySummary,
    OnlineMode,
    SearchScope,
    ViewMode,
} from '../api/types';
import type { ThemePreference } from '../hooks/useTheme';

export interface SearchFilters {
    discipline: string;
    author: string;
    localPublisher: string;
    yearFrom: string;
    yearTo: string;
    format: '' | 'pdf' | 'html';
    localSort: 'recent' | 'year_desc' | 'citations_desc' | 'title_asc';
    onlineMode: OnlineMode;
    onlineSort: 'relevance' | 'citations';
    publishers: string[];
    openSources: string[];
    oaOnly: boolean;
    uploadedOnly: boolean;
    includeMetadataOnly: boolean;
}

interface TopSearchBarProps {
    query: string;
    scope: SearchScope;
    viewMode: ViewMode;
    showDetails: boolean;
    filters: SearchFilters;
    presets?: DiscoverPresets;
    summary?: LibrarySummary;
    theme: ThemePreference;
    onCycleTheme: () => void;
    onQueryChange: (q: string) => void;
    onSubmitSearch: () => void;
    onScopeChange: (scope: SearchScope) => void;
    onViewModeChange: (mode: ViewMode) => void;
    onToggleDetails: () => void;
    onFiltersChange: (next: SearchFilters) => void;
}

export function TopSearchBar({
    query,
    scope,
    viewMode,
    showDetails,
    filters,
    presets,
    summary,
    theme,
    onCycleTheme,
    onQueryChange,
    onSubmitSearch,
    onScopeChange,
    onViewModeChange,
    onToggleDetails,
    onFiltersChange,
}: TopSearchBarProps) {
    const inputRef = useRef<HTMLInputElement>(null);
    const [showFilterPopover, setShowFilterPopover] = useState(false);

    // Google Drive "/" shortcut to focus search bar
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (
                e.key === '/' &&
                document.activeElement?.tagName !== 'INPUT' &&
                document.activeElement?.tagName !== 'TEXTAREA'
            ) {
                e.preventDefault();
                inputRef.current?.focus();
            }
            if (e.key === 'Escape' && showFilterPopover) {
                setShowFilterPopover(false);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [showFilterPopover]);

    const toggleListValue = (list: string[], val: string) =>
        list.includes(val) ? list.filter((x) => x !== val) : [...list, val];

    const activeFilterCount =
        (filters.author.trim() ? 1 : 0) +
        (filters.localPublisher.trim() ? 1 : 0) +
        (filters.yearFrom ? 1 : 0) +
        (filters.yearTo ? 1 : 0) +
        (filters.format ? 1 : 0) +
        (filters.publishers.length > 0 ? 1 : 0) +
        (filters.openSources.length > 0 ? 1 : 0) +
        (filters.oaOnly ? 1 : 0) +
        (filters.uploadedOnly ? 1 : 0);

    // Build removable active filter chips (shown below header when any facet is active)
    const chips: Array<{ key: string; label: string; onRemove: () => void }> = [];
    if (filters.discipline !== 'all') {
        chips.push({
            key: 'discipline',
            label: `Discipline: ${filters.discipline}`,
            onRemove: () => onFiltersChange({ ...filters, discipline: 'all' }),
        });
    }
    if (filters.author.trim()) {
        chips.push({
            key: 'author',
            label: `Author: ${filters.author.trim()}`,
            onRemove: () => onFiltersChange({ ...filters, author: '' }),
        });
    }
    if (filters.localPublisher.trim()) {
        chips.push({
            key: 'localPublisher',
            label: `Publisher: ${filters.localPublisher.trim()}`,
            onRemove: () => onFiltersChange({ ...filters, localPublisher: '' }),
        });
    }
    if (filters.publishers.length > 0) {
        chips.push({
            key: 'publishers',
            label: `Publishers: ${filters.publishers.join(', ')}`,
            onRemove: () => onFiltersChange({ ...filters, publishers: [] }),
        });
    }
    if (filters.openSources.length > 0) {
        chips.push({
            key: 'openSources',
            label: `OA DBs: ${filters.openSources.join(', ')}`,
            onRemove: () => onFiltersChange({ ...filters, openSources: [] }),
        });
    }
    if (filters.yearFrom || filters.yearTo) {
        chips.push({
            key: 'years',
            label: `Year: ${filters.yearFrom || '…'}–${filters.yearTo || '…'}`,
            onRemove: () => onFiltersChange({ ...filters, yearFrom: '', yearTo: '' }),
        });
    }
    if (filters.format) {
        chips.push({
            key: 'format',
            label: `Format: ${filters.format.toUpperCase()}`,
            onRemove: () => onFiltersChange({ ...filters, format: '' }),
        });
    }
    if (filters.oaOnly) {
        chips.push({
            key: 'oaOnly',
            label: 'Free OA Only',
            onRemove: () => onFiltersChange({ ...filters, oaOnly: false }),
        });
    }
    if (filters.uploadedOnly) {
        chips.push({
            key: 'uploadedOnly',
            label: 'My Uploads',
            onRemove: () => onFiltersChange({ ...filters, uploadedOnly: false }),
        });
    }

    const themeTitle =
        theme === 'light'
            ? 'Theme: Light (click or Shift+D for Dark)'
            : theme === 'dark'
              ? 'Theme: Dark (click or Shift+D for System)'
              : 'Theme: System (click or Shift+D for Light)';

    return (
        <div className="relative z-20 shrink-0 border-b border-[#E5E7EB] bg-[#F8FAFD] dark:border-[#333639] dark:bg-[#131314]">
            <header className="flex h-16 items-center justify-between gap-4 px-5">
                {/* Google Drive Omnibar */}
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        onSubmitSearch();
                    }}
                    className="relative flex w-full max-w-3xl items-center rounded-full border border-transparent bg-[#E9EEF6] px-2 py-1.5 transition focus-within:border-[#C2D7F8] focus-within:bg-white focus-within:shadow-sm dark:bg-[#282A2C] dark:focus-within:border-[#8AB4F8]/50 dark:focus-within:bg-[#1E1F20]"
                >
                    {/* Scope Switcher */}
                    <div className="mr-1.5 flex shrink-0 items-center rounded-full bg-white/80 p-0.5 text-[11.5px] font-medium shadow-2xs dark:bg-[#131314]/80">
                        {(
                            [
                                { id: 'local', label: 'My Library' },
                                { id: 'online', label: 'Online' },
                                { id: 'unified', label: 'Both' },
                            ] as const
                        ).map((opt) => (
                            <button
                                key={opt.id}
                                type="button"
                                onClick={() => onScopeChange(opt.id)}
                                className={`rounded-full px-2.5 py-1 transition ${
                                    scope === opt.id
                                        ? 'bg-[#1A73E8] text-white dark:bg-[#8AB4F8] dark:text-[#131314]'
                                        : 'text-[#4B5563] hover:text-[#111827] dark:text-[#9AA0A6] dark:hover:text-[#E3E3E3]'
                                }`}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>

                    <Search className="mx-2 h-4 w-4 shrink-0 text-[#5F6368] dark:text-[#9AA0A6]" />

                    <input
                        ref={inputRef}
                        type="text"
                        value={query}
                        onChange={(e) => onQueryChange(e.target.value)}
                        placeholder={
                            scope === 'local'
                                ? 'Search PDFs, authors, full text — or filter by facets alone (press /)'
                                : 'Keywords optional when filters are set (discipline, author, publisher, year)'
                        }
                        className="w-full bg-transparent text-[13.5px] text-[#1F2937] placeholder:text-[#6B7280] focus:outline-none dark:text-[#E3E3E3] dark:placeholder:text-[#9AA0A6]"
                    />

                    {query && (
                        <button
                            type="button"
                            onClick={() => onQueryChange('')}
                            className="rounded-full p-1 text-[#5F6368] hover:bg-[#E5E7EB] dark:text-[#9AA0A6] dark:hover:bg-[#333639]"
                            title="Clear search"
                        >
                            <X className="h-3.5 w-3.5" />
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={() => setShowFilterPopover((v) => !v)}
                        className={`relative ml-1 rounded-full p-1.5 transition ${
                            showFilterPopover || activeFilterCount > 0
                                ? 'bg-[#E8F0FE] text-[#1557B0] dark:bg-[#1A355E] dark:text-[#8AB4F8]'
                                : 'text-[#5F6368] hover:bg-[#DCE3EE] dark:text-[#9AA0A6] dark:hover:bg-[#333639]'
                        }`}
                        title="Search options & filters"
                    >
                        <SlidersHorizontal className="h-4 w-4" />
                        {activeFilterCount > 0 && (
                            <span className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#1A73E8] text-[10px] font-semibold text-white dark:bg-[#8AB4F8] dark:text-[#131314]">
                                {activeFilterCount}
                            </span>
                        )}
                    </button>

                    {/* Advanced Filter Popover */}
                    {showFilterPopover && (
                        <div className="absolute top-13 right-0 left-0 z-40 rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-xl dark:border-[#333639] dark:bg-[#1E1F20]">
                            <div className="mb-3 flex items-center justify-between">
                                <span className="text-[13px] font-semibold text-[#1F2937] dark:text-[#E3E3E3]">
                                    Search & Filter Options (Keywords Optional)
                                </span>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            onFiltersChange({
                                                ...filters,
                                                discipline: 'all',
                                                author: '',
                                                localPublisher: '',
                                                yearFrom: '',
                                                yearTo: '',
                                                format: '',
                                                publishers: [],
                                                openSources: [],
                                                oaOnly: false,
                                                uploadedOnly: false,
                                            })
                                        }
                                        className="text-[12px] text-[#1A73E8] hover:underline dark:text-[#8AB4F8]"
                                    >
                                        Reset filters
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setShowFilterPopover(false)}
                                        className="rounded-full p-1 text-[#5F6368] hover:bg-[#F3F4F6] dark:text-[#9AA0A6] dark:hover:bg-[#282A2C]"
                                    >
                                        <X className="h-4 w-4" />
                                    </button>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 gap-3.5 text-[12.5px] sm:grid-cols-3">
                                <div>
                                    <label className="mb-1 block text-[11.5px] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                                        Discipline
                                    </label>
                                    <select
                                        value={filters.discipline}
                                        onChange={(e) =>
                                            onFiltersChange({
                                                ...filters,
                                                discipline: e.target.value,
                                            })
                                        }
                                        className="w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-[12.5px] text-[#1F2937] dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                                    >
                                        <option value="all">All Disciplines</option>
                                        <option value="history">History</option>
                                        <option value="archaeology">Archaeology</option>
                                        <option value="philosophy">Philosophy</option>
                                        <option value="humanities">Humanities</option>
                                    </select>
                                </div>

                                <div>
                                    <label className="mb-1 block text-[11.5px] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                                        Author
                                    </label>
                                    <input
                                        type="text"
                                        placeholder="e.g. Martha Nussbaum"
                                        value={filters.author}
                                        onChange={(e) =>
                                            onFiltersChange({ ...filters, author: e.target.value })
                                        }
                                        className="w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-[12.5px] text-[#1F2937] dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                                    />
                                </div>

                                <div>
                                    <label className="mb-1 block text-[11.5px] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                                        Year Range
                                    </label>
                                    <div className="flex items-center gap-1.5">
                                        <input
                                            type="number"
                                            placeholder="From"
                                            value={filters.yearFrom}
                                            onChange={(e) =>
                                                onFiltersChange({
                                                    ...filters,
                                                    yearFrom: e.target.value,
                                                })
                                            }
                                            className="w-full rounded-lg border border-[#D1D5DB] bg-white px-2 py-1.5 text-[12.5px] text-[#1F2937] dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                                        />
                                        <span className="text-[#9CA3AF]">–</span>
                                        <input
                                            type="number"
                                            placeholder="To"
                                            value={filters.yearTo}
                                            onChange={(e) =>
                                                onFiltersChange({
                                                    ...filters,
                                                    yearTo: e.target.value,
                                                })
                                            }
                                            className="w-full rounded-lg border border-[#D1D5DB] bg-white px-2 py-1.5 text-[12.5px] text-[#1F2937] dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                                        />
                                    </div>
                                </div>

                                {scope !== 'online' && (
                                    <div>
                                        <label className="mb-1 block text-[11.5px] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                                            Local Publisher
                                        </label>
                                        <input
                                            type="text"
                                            list="local-publishers-list"
                                            placeholder="e.g. Cambridge, Oxford"
                                            value={filters.localPublisher}
                                            onChange={(e) =>
                                                onFiltersChange({
                                                    ...filters,
                                                    localPublisher: e.target.value,
                                                })
                                            }
                                            className="w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-[12.5px] text-[#1F2937] dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                                        />
                                        <datalist id="local-publishers-list">
                                            {(summary?.publishers ?? []).map((p) => (
                                                <option key={p.publisher} value={p.publisher} />
                                            ))}
                                        </datalist>
                                    </div>
                                )}

                                {scope === 'local' ? (
                                    <div>
                                        <label className="mb-1 block text-[11.5px] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                                            Format
                                        </label>
                                        <select
                                            value={filters.format}
                                            onChange={(e) =>
                                                onFiltersChange({
                                                    ...filters,
                                                    format: e.target.value as '' | 'pdf' | 'html',
                                                })
                                            }
                                            className="w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-[12.5px] text-[#1F2937] dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                                        >
                                            <option value="">PDF & HTML</option>
                                            <option value="pdf">PDF Only</option>
                                            <option value="html">HTML / Markdown Only</option>
                                        </select>
                                    </div>
                                ) : (
                                    <div>
                                        <label className="mb-1 block text-[11.5px] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                                            Online Ranking
                                        </label>
                                        <select
                                            value={filters.onlineSort}
                                            onChange={(e) =>
                                                onFiltersChange({
                                                    ...filters,
                                                    onlineSort: e.target.value as
                                                        | 'relevance'
                                                        | 'citations',
                                                })
                                            }
                                            className="w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-[12.5px] text-[#1F2937] dark:border-[#3C4043] dark:bg-[#131314] dark:text-[#E3E3E3]"
                                        >
                                            <option value="relevance">Relevance</option>
                                            <option value="citations">
                                                Top Cited (Reference Papers)
                                            </option>
                                        </select>
                                    </div>
                                )}
                            </div>

                            {scope !== 'local' && (
                                <div className="mt-4 space-y-3 border-t border-[#E5E7EB] pt-3 dark:border-[#333639]">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                            <span className="text-[11.5px] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                                                Online Source Mode:
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    onFiltersChange({
                                                        ...filters,
                                                        onlineMode: 'all',
                                                    })
                                                }
                                                className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium ${
                                                    filters.onlineMode === 'all'
                                                        ? 'bg-[#E8F0FE] text-[#1557B0] dark:bg-[#1A355E] dark:text-[#8AB4F8]'
                                                        : 'bg-[#F3F4F6] text-[#4B5563] dark:bg-[#282A2C] dark:text-[#9AA0A6]'
                                                }`}
                                            >
                                                All Publishers (OpenAlex / Crossref)
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    onFiltersChange({
                                                        ...filters,
                                                        onlineMode: 'open',
                                                    })
                                                }
                                                className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium ${
                                                    filters.onlineMode === 'open'
                                                        ? 'bg-[#E4F7FB] text-[#007B83] dark:bg-[#0E363A] dark:text-[#78D9EC]'
                                                        : 'bg-[#F3F4F6] text-[#4B5563] dark:bg-[#282A2C] dark:text-[#9AA0A6]'
                                                }`}
                                            >
                                                Free Open-Access DBs (Zero Login)
                                            </button>
                                        </div>

                                        {filters.onlineMode === 'all' && (
                                            <label className="flex items-center gap-1.5 text-[12px] text-[#374151] dark:text-[#C4C7C5]">
                                                <input
                                                    type="checkbox"
                                                    checked={filters.oaOnly}
                                                    onChange={(e) =>
                                                        onFiltersChange({
                                                            ...filters,
                                                            oaOnly: e.target.checked,
                                                        })
                                                    }
                                                    className="rounded border-[#D1D5DB]"
                                                />
                                                Free Open-Access Only
                                            </label>
                                        )}
                                    </div>

                                    {filters.onlineMode === 'all' && presets?.publishers && (
                                        <div>
                                            <div className="mb-1.5 text-[11.5px] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                                                Publishers (optional filter)
                                            </div>
                                            <div className="flex flex-wrap gap-1.5">
                                                {presets.publishers.map((pub) => {
                                                    const active = filters.publishers.includes(
                                                        pub.id,
                                                    );
                                                    return (
                                                        <button
                                                            key={pub.id}
                                                            type="button"
                                                            onClick={() =>
                                                                onFiltersChange({
                                                                    ...filters,
                                                                    publishers: toggleListValue(
                                                                        filters.publishers,
                                                                        pub.id,
                                                                    ),
                                                                })
                                                            }
                                                            className={`rounded-full border px-2.5 py-0.5 text-[11.5px] transition ${
                                                                active
                                                                    ? 'border-[#1A73E8] bg-[#E8F0FE] font-medium text-[#1557B0] dark:border-[#8AB4F8] dark:bg-[#1A355E] dark:text-[#8AB4F8]'
                                                                    : 'border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F9FAFB] dark:border-[#333639] dark:bg-[#131314] dark:text-[#9AA0A6] dark:hover:bg-[#282A2C]'
                                                            }`}
                                                        >
                                                            {pub.id}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}

                                    {filters.onlineMode === 'open' && presets?.openSources && (
                                        <div>
                                            <div className="mb-1.5 text-[11.5px] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                                                Open-Access Repositories (leave empty for discipline
                                                defaults)
                                            </div>
                                            <div className="flex flex-wrap gap-1.5">
                                                {presets.openSources.map((src) => {
                                                    const active = filters.openSources.includes(
                                                        src.id,
                                                    );
                                                    return (
                                                        <button
                                                            key={src.id}
                                                            type="button"
                                                            onClick={() =>
                                                                onFiltersChange({
                                                                    ...filters,
                                                                    openSources: toggleListValue(
                                                                        filters.openSources,
                                                                        src.id,
                                                                    ),
                                                                })
                                                            }
                                                            title={src.name}
                                                            className={`rounded-full border px-2.5 py-0.5 text-[11.5px] transition ${
                                                                active
                                                                    ? 'border-[#007B83] bg-[#E4F7FB] font-medium text-[#007B83] dark:border-[#78D9EC] dark:bg-[#0E363A] dark:text-[#78D9EC]'
                                                                    : 'border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F9FAFB] dark:border-[#333639] dark:bg-[#131314] dark:text-[#9AA0A6] dark:hover:bg-[#282A2C]'
                                                            }`}
                                                        >
                                                            {src.id}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E7EB] pt-3 dark:border-[#333639]">
                                <div className="flex flex-wrap items-center gap-4">
                                    <label className="flex items-center gap-1.5 text-[12px] text-[#4B5563] dark:text-[#C4C7C5]">
                                        <input
                                            type="checkbox"
                                            checked={filters.uploadedOnly}
                                            onChange={(e) =>
                                                onFiltersChange({
                                                    ...filters,
                                                    uploadedOnly: e.target.checked,
                                                })
                                            }
                                            className="rounded border-[#D1D5DB]"
                                        />
                                        My Uploaded PDFs only
                                    </label>
                                    <label className="flex items-center gap-1.5 text-[12px] text-[#4B5563] dark:text-[#C4C7C5]">
                                        <input
                                            type="checkbox"
                                            checked={filters.includeMetadataOnly}
                                            onChange={(e) =>
                                                onFiltersChange({
                                                    ...filters,
                                                    includeMetadataOnly: e.target.checked,
                                                })
                                            }
                                            className="rounded border-[#D1D5DB]"
                                        />
                                        Include catalog-only records
                                    </label>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowFilterPopover(false);
                                        onSubmitSearch();
                                    }}
                                    className="rounded-full bg-[#1A73E8] px-4 py-1.5 text-[12.5px] font-medium text-white hover:bg-[#1557B0] dark:bg-[#8AB4F8] dark:text-[#131314] dark:hover:bg-[#A8C7FA]"
                                >
                                    Apply & Search
                                </button>
                            </div>
                        </div>
                    )}
                </form>

                {/* Right Toolbar: Theme Toggle + View Mode + Inspector Toggle */}
                <div className="flex shrink-0 items-center gap-2">
                    <button
                        type="button"
                        onClick={onCycleTheme}
                        title={themeTitle}
                        aria-label={themeTitle}
                        className="rounded-full border border-[#DADCE0] bg-white p-2 text-[#5F6368] transition hover:bg-[#F3F4F6] hover:text-[#111827] dark:border-[#333639] dark:bg-[#1E1F20] dark:text-[#9AA0A6] dark:hover:bg-[#282A2C] dark:hover:text-[#E3E3E3]"
                    >
                        {theme === 'light' ? (
                            <Sun className="h-4 w-4" />
                        ) : theme === 'dark' ? (
                            <Moon className="h-4 w-4 text-[#8AB4F8]" />
                        ) : (
                            <Monitor className="h-4 w-4" />
                        )}
                    </button>

                    <div className="flex items-center rounded-full border border-[#DADCE0] bg-white p-0.5 dark:border-[#333639] dark:bg-[#1E1F20]">
                        <button
                            type="button"
                            onClick={() => onViewModeChange('list')}
                            title="List view"
                            className={`rounded-full p-1.5 transition ${
                                viewMode === 'list'
                                    ? 'bg-[#E8F0FE] text-[#1557B0] dark:bg-[#1A355E] dark:text-[#8AB4F8]'
                                    : 'text-[#5F6368] hover:text-[#111827] dark:text-[#9AA0A6] dark:hover:text-[#E3E3E3]'
                            }`}
                        >
                            <List className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            onClick={() => onViewModeChange('grid')}
                            title="Grid view"
                            className={`rounded-full p-1.5 transition ${
                                viewMode === 'grid'
                                    ? 'bg-[#E8F0FE] text-[#1557B0] dark:bg-[#1A355E] dark:text-[#8AB4F8]'
                                    : 'text-[#5F6368] hover:text-[#111827] dark:text-[#9AA0A6] dark:hover:text-[#E3E3E3]'
                            }`}
                        >
                            <LayoutGrid className="h-4 w-4" />
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={onToggleDetails}
                        title="Toggle details panel (i)"
                        className={`rounded-full p-2 transition ${
                            showDetails
                                ? 'bg-[#E8F0FE] text-[#1557B0] dark:bg-[#1A355E] dark:text-[#8AB4F8]'
                                : 'text-[#5F6368] hover:bg-[#E9EEF6] dark:text-[#9AA0A6] dark:hover:bg-[#282A2C]'
                        }`}
                    >
                        <Info className="h-4 w-4" />
                    </button>
                </div>
            </header>

            {/* Active Filter Chips Bar */}
            {chips.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 border-t border-[#E5E7EB]/70 px-5 py-1.5 text-[11.5px] dark:border-[#333639]/70">
                    <span className="mr-1 text-[#5F6368] dark:text-[#9AA0A6]">Active filters:</span>
                    {chips.map((chip) => (
                        <span
                            key={chip.key}
                            className="inline-flex items-center gap-1 rounded-full bg-[#E8F0FE] px-2.5 py-0.5 font-medium text-[#1557B0] dark:bg-[#1A355E] dark:text-[#8AB4F8]"
                        >
                            {chip.label}
                            <button
                                type="button"
                                onClick={chip.onRemove}
                                className="rounded-full p-0.5 hover:bg-[#D2E3FC] dark:hover:bg-[#25477A]"
                                title={`Remove ${chip.label}`}
                            >
                                <X className="h-3 w-3" />
                            </button>
                        </span>
                    ))}
                    <button
                        type="button"
                        onClick={() =>
                            onFiltersChange({
                                ...filters,
                                discipline: 'all',
                                author: '',
                                localPublisher: '',
                                yearFrom: '',
                                yearTo: '',
                                format: '',
                                publishers: [],
                                openSources: [],
                                oaOnly: false,
                                uploadedOnly: false,
                            })
                        }
                        className="ml-1 text-[11px] font-medium text-[#5F6368] hover:text-[#111827] hover:underline dark:text-[#9AA0A6] dark:hover:text-[#E3E3E3]"
                    >
                        Clear all
                    </button>
                </div>
            )}
        </div>
    );
}
