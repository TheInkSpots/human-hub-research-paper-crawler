import {
    Info,
    LayoutGrid,
    List,
    Search,
    SlidersHorizontal,
    X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { DiscoverPresets, OnlineMode, SearchScope, ViewMode } from '../api/types';

export interface SearchFilters {
    discipline: string;
    yearFrom: string;
    yearTo: string;
    format: '' | 'pdf' | 'html';
    localSort: 'recent' | 'year_desc' | 'citations_desc' | 'title_asc';
    onlineMode: OnlineMode;
    onlineSort: 'relevance' | 'citations';
    publishers: string[];
    openSources: string[];
    oaOnly: boolean;
    includeMetadataOnly: boolean;
}

interface TopSearchBarProps {
    query: string;
    scope: SearchScope;
    viewMode: ViewMode;
    showDetails: boolean;
    filters: SearchFilters;
    presets?: DiscoverPresets;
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
        (filters.yearFrom ? 1 : 0) +
        (filters.yearTo ? 1 : 0) +
        (filters.format ? 1 : 0) +
        (filters.publishers.length > 0 ? 1 : 0) +
        (filters.openSources.length > 0 ? 1 : 0) +
        (filters.oaOnly ? 1 : 0);

    return (
        <header className="relative z-20 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-[#E5E7EB] bg-[#F8FAFD] px-5">
            {/* Google Drive Omnibar */}
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    onSubmitSearch();
                }}
                className="relative flex w-full max-w-3xl items-center rounded-full border border-transparent bg-[#E9EEF6] px-2 py-1.5 transition focus-within:border-[#C2D7F8] focus-within:bg-white focus-within:shadow-sm"
            >
                {/* Scope Switcher */}
                <div className="mr-1.5 flex shrink-0 items-center rounded-full bg-white/80 p-0.5 text-[11.5px] font-medium shadow-2xs">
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
                                    ? 'bg-[#1A73E8] text-white'
                                    : 'text-[#4B5563] hover:text-[#111827]'
                            }`}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>

                <Search className="mx-2 h-4 w-4 shrink-0 text-[#5F6368]" />

                <input
                    ref={inputRef}
                    type="text"
                    value={query}
                    onChange={(e) => onQueryChange(e.target.value)}
                    placeholder={
                        scope === 'local'
                            ? 'Search downloaded PDFs, authors, abstracts, full text... (press /)'
                            : 'Search OpenAlex, Crossref, DOAJ, Zenodo... (press Enter)'
                    }
                    className="w-full bg-transparent text-[13.5px] text-[#1F2937] placeholder:text-[#6B7280] focus:outline-none"
                />

                {query && (
                    <button
                        type="button"
                        onClick={() => onQueryChange('')}
                        className="rounded-full p-1 text-[#5F6368] hover:bg-[#E5E7EB]"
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
                            ? 'bg-[#E8F0FE] text-[#1557B0]'
                            : 'text-[#5F6368] hover:bg-[#DCE3EE]'
                    }`}
                    title="Search options & filters"
                >
                    <SlidersHorizontal className="h-4 w-4" />
                    {activeFilterCount > 0 && (
                        <span className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#1A73E8] text-[10px] font-semibold text-white">
                            {activeFilterCount}
                        </span>
                    )}
                </button>

                {/* Advanced Filter Popover (Google Drive search options panel) */}
                {showFilterPopover && (
                    <div className="absolute top-13 right-0 left-0 z-40 rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-xl">
                        <div className="mb-3 flex items-center justify-between">
                            <span className="text-[13px] font-semibold text-[#1F2937]">
                                Search & Filter Options
                            </span>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() =>
                                        onFiltersChange({
                                            ...filters,
                                            yearFrom: '',
                                            yearTo: '',
                                            format: '',
                                            publishers: [],
                                            openSources: [],
                                            oaOnly: false,
                                        })
                                    }
                                    className="text-[12px] text-[#1A73E8] hover:underline"
                                >
                                    Reset filters
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShowFilterPopover(false)}
                                    className="rounded-full p-1 text-[#5F6368] hover:bg-[#F3F4F6]"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3.5 text-[12.5px] sm:grid-cols-3">
                            <div>
                                <label className="mb-1 block text-[11.5px] font-medium text-[#5F6368]">
                                    Discipline
                                </label>
                                <select
                                    value={filters.discipline}
                                    onChange={(e) =>
                                        onFiltersChange({ ...filters, discipline: e.target.value })
                                    }
                                    className="w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-[12.5px]"
                                >
                                    <option value="all">All Disciplines</option>
                                    <option value="history">History</option>
                                    <option value="archaeology">Archaeology</option>
                                    <option value="philosophy">Philosophy</option>
                                    <option value="humanities">Humanities</option>
                                </select>
                            </div>

                            <div>
                                <label className="mb-1 block text-[11.5px] font-medium text-[#5F6368]">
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
                                        className="w-full rounded-lg border border-[#D1D5DB] px-2 py-1.5 text-[12.5px]"
                                    />
                                    <span className="text-[#9CA3AF]">–</span>
                                    <input
                                        type="number"
                                        placeholder="To"
                                        value={filters.yearTo}
                                        onChange={(e) =>
                                            onFiltersChange({ ...filters, yearTo: e.target.value })
                                        }
                                        className="w-full rounded-lg border border-[#D1D5DB] px-2 py-1.5 text-[12.5px]"
                                    />
                                </div>
                            </div>

                            {scope === 'local' ? (
                                <div>
                                    <label className="mb-1 block text-[11.5px] font-medium text-[#5F6368]">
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
                                        className="w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-[12.5px]"
                                    >
                                        <option value="">PDF & HTML</option>
                                        <option value="pdf">PDF Only</option>
                                        <option value="html">HTML / Markdown Only</option>
                                    </select>
                                </div>
                            ) : (
                                <div>
                                    <label className="mb-1 block text-[11.5px] font-medium text-[#5F6368]">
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
                                        className="w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-[12.5px]"
                                    >
                                        <option value="relevance">Relevance</option>
                                        <option value="citations">Top Cited (Reference Papers)</option>
                                    </select>
                                </div>
                            )}
                        </div>

                        {scope !== 'local' && (
                            <div className="mt-4 space-y-3 border-t border-[#E5E7EB] pt-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <span className="text-[11.5px] font-medium text-[#5F6368]">
                                            Online Source Mode:
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                onFiltersChange({ ...filters, onlineMode: 'all' })
                                            }
                                            className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium ${
                                                filters.onlineMode === 'all'
                                                    ? 'bg-[#E8F0FE] text-[#1557B0]'
                                                    : 'bg-[#F3F4F6] text-[#4B5563]'
                                            }`}
                                        >
                                            All Publishers (OpenAlex / Crossref)
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                onFiltersChange({ ...filters, onlineMode: 'open' })
                                            }
                                            className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium ${
                                                filters.onlineMode === 'open'
                                                    ? 'bg-[#E4F7FB] text-[#007B83]'
                                                    : 'bg-[#F3F4F6] text-[#4B5563]'
                                            }`}
                                        >
                                            Free Open-Access DBs (Zero Login)
                                        </button>
                                    </div>

                                    {filters.onlineMode === 'all' && (
                                        <label className="flex items-center gap-1.5 text-[12px] text-[#374151]">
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
                                        <div className="mb-1.5 text-[11.5px] font-medium text-[#5F6368]">
                                            Publishers (optional filter)
                                        </div>
                                        <div className="flex flex-wrap gap-1.5">
                                            {presets.publishers.map((pub) => {
                                                const active = filters.publishers.includes(pub.id);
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
                                                                ? 'border-[#1A73E8] bg-[#E8F0FE] font-medium text-[#1557B0]'
                                                                : 'border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F9FAFB]'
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
                                        <div className="mb-1.5 text-[11.5px] font-medium text-[#5F6368]">
                                            Open-Access Repositories (leave empty for discipline defaults)
                                        </div>
                                        <div className="flex flex-wrap gap-1.5">
                                            {presets.openSources.map((src) => {
                                                const active = filters.openSources.includes(src.id);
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
                                                                ? 'border-[#007B83] bg-[#E4F7FB] font-medium text-[#007B83]'
                                                                : 'border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F9FAFB]'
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

                        <div className="mt-4 flex items-center justify-between border-t border-[#E5E7EB] pt-3">
                            <label className="flex items-center gap-1.5 text-[12px] text-[#4B5563]">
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
                                Include catalog-only (un-downloaded) local records
                            </label>
                            <button
                                type="button"
                                onClick={() => {
                                    setShowFilterPopover(false);
                                    onSubmitSearch();
                                }}
                                className="rounded-full bg-[#1A73E8] px-4 py-1.5 text-[12.5px] font-medium text-white hover:bg-[#1557B0]"
                            >
                                Apply & Search
                            </button>
                        </div>
                    </div>
                )}
            </form>

            {/* Right Toolbar: View Mode + Inspector Toggle */}
            <div className="flex shrink-0 items-center gap-2">
                <div className="flex items-center rounded-full border border-[#DADCE0] bg-white p-0.5">
                    <button
                        type="button"
                        onClick={() => onViewModeChange('list')}
                        title="List view"
                        className={`rounded-full p-1.5 transition ${
                            viewMode === 'list'
                                ? 'bg-[#E8F0FE] text-[#1557B0]'
                                : 'text-[#5F6368] hover:text-[#111827]'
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
                                ? 'bg-[#E8F0FE] text-[#1557B0]'
                                : 'text-[#5F6368] hover:text-[#111827]'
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
                            ? 'bg-[#E8F0FE] text-[#1557B0]'
                            : 'text-[#5F6368] hover:bg-[#E9EEF6]'
                    }`}
                >
                    <Info className="h-4 w-4" />
                </button>
            </div>
        </header>
    );
}
