import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
    AlertTriangle,
    ChevronLeft,
    ChevronRight,
    Compass,
    Library,
    Loader2,
    RefreshCw,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    cancelDownloadJob,
    enqueueDownloadJob,
    fetchAuthStatus,
    fetchDiscoverPresets,
    fetchJobs,
    fetchLibrary,
    fetchLibrarySummary,
    fetchPaperDetail,
    searchDiscover,
    searchLibrary,
} from './api/client';
import type {
    ActiveNav,
    DownloadJob,
    JobsListResponse,
    LibraryPaper,
    RemotePaperCandidate,
    SearchScope,
    ViewMode,
} from './api/types';
import { AcquireModal } from './components/AcquireModal';
import { DetailsDrawer } from './components/DetailsDrawer';
import { ImportDoiModal } from './components/ImportDoiModal';
import { PaperGridView } from './components/PaperGridView';
import { PaperListView } from './components/PaperListView';
import { PdfReaderModal } from './components/PdfReaderModal';
import { FloatingQueueToast, QueuePageView } from './components/QueuePanel';
import { Sidebar } from './components/Sidebar';
import { type SearchFilters, TopSearchBar } from './components/TopSearchBar';
import { RemoteResults } from './components/RemoteResults';

const DEFAULT_FILTERS: SearchFilters = {
    discipline: 'all',
    yearFrom: '',
    yearTo: '',
    format: '',
    localSort: 'recent',
    onlineMode: 'all',
    onlineSort: 'relevance',
    publishers: [],
    openSources: [],
    oaOnly: false,
    includeMetadataOnly: false,
};

function useDebouncedValue<T>(value: T, delayMs: number): T {
    const [debounced, setDebounced] = useState(value);
    useEffect(() => {
        const t = setTimeout(() => setDebounced(value), delayMs);
        return () => clearTimeout(t);
    }, [value, delayMs]);
    return debounced;
}

function upsertJobInList(prev: JobsListResponse | undefined, incoming: DownloadJob): JobsListResponse {
    const list = prev?.jobs ? [...prev.jobs] : [];
    const idx = list.findIndex((j) => j.id === incoming.id);
    if (idx >= 0) {
        list[idx] = incoming;
    } else {
        list.unshift(incoming);
    }
    const activeCount = list.filter(
        (j) => j.status === 'queued' || j.status === 'running' || j.status === 'pacing_wait',
    ).length;
    return { activeCount, jobs: list };
}

export default function App() {
    const queryClient = useQueryClient();

    // Navigation & layout state
    const [activeNav, setActiveNav] = useState<ActiveNav>('library');
    const [scope, setScope] = useState<SearchScope>('local');
    const [viewMode, setViewMode] = useState<ViewMode>('list');
    const [showDetails, setShowDetails] = useState<boolean>(true);
    const [page, setPage] = useState<number>(1);

    // Search & filter state
    const [query, setQuery] = useState<string>('');
    const debouncedLocalQuery = useDebouncedValue(query.trim(), 250);
    const [filters, setFilters] = useState<SearchFilters>(DEFAULT_FILTERS);
    const [submittedOnlineRequest, setSubmittedOnlineRequest] = useState<{
        q: string;
        filters: SearchFilters;
        nonce: number;
    } | null>(null);

    // Selection & modals
    const [selectedLocal, setSelectedLocal] = useState<LibraryPaper | null>(null);
    const [selectedRemote, setSelectedRemote] = useState<RemotePaperCandidate | null>(null);
    const [readerPaper, setReaderPaper] = useState<LibraryPaper | null>(null);
    const [showImportModal, setShowImportModal] = useState(false);
    const [acquireCandidates, setAcquireCandidates] = useState<RemotePaperCandidate[] | null>(null);
    const [authExpiredNotice, setAuthExpiredNotice] = useState<string | null>(null);
    const [toast, setToast] = useState<string | null>(null);

    const showToast = useCallback((msg: string) => {
        setToast(msg);
    }, []);

    useEffect(() => {
        if (!toast) return;
        const t = setTimeout(() => setToast(null), 3500);
        return () => clearTimeout(t);
    }, [toast]);

    // Keyboard shortcut: 'i' toggles Details Drawer
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const tag = document.activeElement?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
            if (e.key === 'i' && !e.metaKey && !e.ctrlKey && !e.altKey) {
                setShowDetails((v) => !v);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    // Queries: summary, presets, auth status, jobs
    const summaryQuery = useQuery({
        queryKey: ['library-summary', !filters.includeMetadataOnly],
        queryFn: () => fetchLibrarySummary(!filters.includeMetadataOnly),
    });

    const presetsQuery = useQuery({
        queryKey: ['discover-presets'],
        queryFn: fetchDiscoverPresets,
        staleTime: 1000 * 60 * 30,
    });

    const authStatusQuery = useQuery({
        queryKey: ['auth-status'],
        queryFn: () => fetchAuthStatus(false),
        staleTime: 1000 * 60 * 5,
    });

    const jobsQuery = useQuery({
        queryKey: ['jobs'],
        queryFn: fetchJobs,
    });

    // Live SSE subscription for download jobs & library updates
    useEffect(() => {
        const es = new EventSource('/api/jobs/stream');

        const handleJobEvent = (e: MessageEvent) => {
            try {
                const parsed = JSON.parse(e.data) as { job?: DownloadJob } | DownloadJob;
                const job = 'job' in parsed && parsed.job ? parsed.job : (parsed as DownloadJob);
                if (job?.id) {
                    queryClient.setQueryData<JobsListResponse>(['jobs'], (prev) =>
                        upsertJobInList(prev, job),
                    );
                }
            } catch {
                // ignore malformed SSE event
            }
        };

        es.addEventListener('snapshot', (e: MessageEvent) => {
            try {
                const snap = JSON.parse(e.data) as JobsListResponse;
                if (Array.isArray(snap.jobs)) {
                    queryClient.setQueryData(['jobs'], snap);
                }
            } catch {
                // ignore
            }
        });

        es.addEventListener('job:created', handleJobEvent);
        es.addEventListener('job:updated', handleJobEvent);
        es.addEventListener('job:pacing_wait', handleJobEvent);
        es.addEventListener('job:paper_done', (e: MessageEvent) => {
            handleJobEvent(e);
            void queryClient.invalidateQueries({ queryKey: ['library'] });
            void queryClient.invalidateQueries({ queryKey: ['library-summary'] });
            void queryClient.invalidateQueries({ queryKey: ['discover'] });
        });
        es.addEventListener('job:completed', (e: MessageEvent) => {
            handleJobEvent(e);
            void queryClient.invalidateQueries({ queryKey: ['library'] });
            void queryClient.invalidateQueries({ queryKey: ['library-summary'] });
            void queryClient.invalidateQueries({ queryKey: ['discover'] });
        });
        es.addEventListener('job:failed', handleJobEvent);
        es.addEventListener('job:auth_expired', (e: MessageEvent) => {
            handleJobEvent(e);
            setAuthExpiredNotice(
                'CUHK institutional session expired during download. Run pnpm run auth:login in your terminal, then refresh CUHK status.',
            );
            void queryClient.invalidateQueries({ queryKey: ['auth-status'] });
        });
        es.addEventListener('library:updated', () => {
            void queryClient.invalidateQueries({ queryKey: ['library'] });
            void queryClient.invalidateQueries({ queryKey: ['library-summary'] });
        });

        return () => es.close();
    }, [queryClient]);

    // Local Library Query (either browse or full-text search)
    const isLocalSearchActive = debouncedLocalQuery.length > 0;

    const localBrowseQuery = useQuery({
        queryKey: [
            'library',
            'browse',
            filters.discipline,
            filters.yearFrom,
            filters.yearTo,
            filters.format,
            filters.localSort,
            filters.includeMetadataOnly,
            page,
        ],
        queryFn: () =>
            fetchLibrary({
                discipline: filters.discipline,
                yearFrom: filters.yearFrom || undefined,
                yearTo: filters.yearTo || undefined,
                format: filters.format || undefined,
                downloadedOnly: !filters.includeMetadataOnly,
                sort: filters.localSort,
                page,
                pageSize: 50,
            }),
        enabled: !isLocalSearchActive && (scope === 'local' || scope === 'unified'),
    });

    const localSearchQuery = useQuery({
        queryKey: [
            'library',
            'search',
            debouncedLocalQuery,
            filters.discipline,
            filters.yearFrom,
            filters.yearTo,
            filters.format,
            filters.includeMetadataOnly,
        ],
        queryFn: () =>
            searchLibrary({
                q: debouncedLocalQuery,
                discipline: filters.discipline,
                yearFrom: filters.yearFrom || undefined,
                yearTo: filters.yearTo || undefined,
                format: filters.format || undefined,
                downloadedOnly: !filters.includeMetadataOnly,
                limit: 50,
            }),
        enabled: isLocalSearchActive && (scope === 'local' || scope === 'unified'),
    });

    const localPapers: LibraryPaper[] = isLocalSearchActive
        ? (localSearchQuery.data?.items ?? [])
        : (localBrowseQuery.data?.items ?? []);
    const localTotal: number = isLocalSearchActive
        ? (localSearchQuery.data?.total ?? 0)
        : (localBrowseQuery.data?.total ?? 0);
    const localLoading = isLocalSearchActive
        ? localSearchQuery.isLoading
        : localBrowseQuery.isLoading;

    // Online Discovery Query (triggered on submit / Enter)
    const discoverQuery = useQuery({
        queryKey: ['discover', submittedOnlineRequest],
        queryFn: () => {
            const req = submittedOnlineRequest!;
            return searchDiscover({
                q: req.q,
                mode: req.filters.onlineMode,
                publishers: req.filters.publishers,
                sources: req.filters.openSources,
                disciplines: req.filters.discipline !== 'all' ? [req.filters.discipline] : [],
                sort: req.filters.onlineSort,
                yearFrom: req.filters.yearFrom || undefined,
                yearTo: req.filters.yearTo || undefined,
                oaOnly: req.filters.oaOnly,
                limit: 20,
            });
        },
        enabled: Boolean(submittedOnlineRequest?.q),
        retry: false,
    });

    // Mutations: Refresh Auth, Quick Download, Cancel Job
    const refreshAuthMutation = useMutation({
        mutationFn: () => fetchAuthStatus(true),
        onSuccess: (status) => {
            queryClient.setQueryData(['auth-status'], status);
            void queryClient.invalidateQueries({ queryKey: ['discover'] });
            if (status.ok) {
                setAuthExpiredNotice(null);
                showToast('CUHK institutional session verified.');
            } else {
                showToast(status.reason ?? 'CUHK session not active (Free OA still available).');
            }
        },
        onError: (err: Error) => showToast(`Auth check failed: ${err.message}`),
    });

    const quickDownloadMutation = useMutation({
        mutationFn: (vars: {
            candidates: RemotePaperCandidate[];
            authPreference?: 'auto' | 'open-access-only' | 'ezproxy';
            metadataOnly?: boolean;
        }) =>
            enqueueDownloadJob({
                targets: vars.candidates.map((c) => ({ paper: c.paper })),
                authPreference: vars.authPreference ?? 'auto',
                intervalMinutes: 0,
                jitter: true,
                metadataOnly: vars.metadataOnly ?? false,
            }),
        onSuccess: (res, vars) => {
            queryClient.setQueryData<JobsListResponse>(['jobs'], (prev) =>
                upsertJobInList(prev, res.job),
            );
            showToast(
                vars.metadataOnly
                    ? `Saved metadata for ${vars.candidates.length} paper(s).`
                    : `Queued download for ${vars.candidates.length} paper(s).`,
            );
        },
        onError: (err: Error) => showToast(`Download enqueue failed: ${err.message}`),
    });

    const cancelJobMutation = useMutation({
        mutationFn: (jobId: string) => cancelDownloadJob(jobId),
        onSuccess: (res) => {
            queryClient.setQueryData<JobsListResponse>(['jobs'], (prev) =>
                upsertJobInList(prev, res.job),
            );
            showToast(`Cancelled job ${res.job.id}.`);
        },
        onError: (err: Error) => showToast(`Cancel failed: ${err.message}`),
    });

    // Track paper IDs currently active in download queue
    const activeDownloadIds = useMemo(() => {
        const ids = new Set<string>();
        for (const job of jobsQuery.data?.jobs ?? []) {
            if (
                job.status === 'queued' ||
                job.status === 'running' ||
                job.status === 'pacing_wait'
            ) {
                for (const item of job.items) {
                    if (
                        item.status === 'pending' ||
                        item.status === 'checking_oa' ||
                        item.status === 'downloading'
                    ) {
                        ids.add(item.paperId);
                    }
                }
            }
        }
        return ids;
    }, [jobsQuery.data]);

    // Navigation & Search Handlers
    const handleSelectLibraryFolder = (discipline: string) => {
        setActiveNav('library');
        setScope('local');
        setPage(1);
        setFilters((prev) => ({ ...prev, discipline }));
    };

    const handleSelectNav = (nav: ActiveNav) => {
        setActiveNav(nav);
        if (nav === 'discover' && scope === 'local') {
            setScope('online');
        } else if (nav === 'library' && scope === 'online') {
            setScope('local');
        }
    };

    const handleScopeChange = (nextScope: SearchScope) => {
        setScope(nextScope);
        if (nextScope === 'online') {
            setActiveNav('discover');
        } else if (nextScope === 'local') {
            setActiveNav('library');
        } else if (activeNav === 'queue') {
            setActiveNav('discover');
        }
    };

    const handleSubmitSearch = () => {
        const trimmed = query.trim();
        if (scope === 'online' || scope === 'unified') {
            if (!trimmed) {
                showToast('Enter keywords to search online databases.');
                return;
            }
            if (activeNav === 'queue') setActiveNav('discover');
            setSubmittedOnlineRequest({
                q: trimmed,
                filters: { ...filters },
                nonce: Date.now(),
            });
        }
    };

    const handleOpenLocalById = async (paperId: string) => {
        const existing = localPapers.find((p) => p.id === paperId);
        if (existing) {
            setSelectedRemote(null);
            setSelectedLocal(existing);
            setReaderPaper(existing);
            return;
        }
        try {
            const detail = await fetchPaperDetail(paperId);
            setSelectedRemote(null);
            setSelectedLocal(detail);
            setReaderPaper(detail);
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'Could not open local paper.');
        }
    };

    const totalPages = Math.max(1, Math.ceil(localTotal / 50));
    const folderLabel =
        filters.discipline === 'all'
            ? 'My Library'
            : `My Library / ${filters.discipline.charAt(0).toUpperCase() + filters.discipline.slice(1)}`;

    return (
        <div className="flex h-screen w-screen overflow-hidden bg-[#F8FAFD] text-[#1F2937]">
            {/* Left Sidebar */}
            <Sidebar
                activeNav={activeNav}
                selectedDiscipline={filters.discipline}
                summary={summaryQuery.data}
                authStatus={authStatusQuery.data}
                activeJobsCount={jobsQuery.data?.activeCount ?? 0}
                refreshingAuth={refreshAuthMutation.isPending}
                onSelectLibraryFolder={handleSelectLibraryFolder}
                onSelectNav={handleSelectNav}
                onOpenImport={() => setShowImportModal(true)}
                onRefreshAuth={() => refreshAuthMutation.mutate()}
            />

            {/* Main Column (Topbar + Content + Optional Details Drawer) */}
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
                <TopSearchBar
                    query={query}
                    scope={scope}
                    viewMode={viewMode}
                    showDetails={showDetails}
                    filters={filters}
                    presets={presetsQuery.data}
                    onQueryChange={(q) => {
                        setQuery(q);
                        setPage(1);
                    }}
                    onSubmitSearch={handleSubmitSearch}
                    onScopeChange={handleScopeChange}
                    onViewModeChange={setViewMode}
                    onToggleDetails={() => setShowDetails((v) => !v)}
                    onFiltersChange={(next) => {
                        setFilters(next);
                        setPage(1);
                    }}
                />

                {/* Global CUHK Auth Expired Banner */}
                {authExpiredNotice && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F5C2C7] bg-[#FCE8E6] px-5 py-2 text-[12.5px] text-[#991B1B]">
                        <div className="flex items-center gap-2">
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            <span>{authExpiredNotice}</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => refreshAuthMutation.mutate()}
                                className="rounded-full bg-white px-3 py-1 text-[11.5px] font-medium text-[#991B1B] shadow-2xs hover:bg-[#FEF2F2]"
                            >
                                Refresh CUHK Status
                            </button>
                            <button
                                type="button"
                                onClick={() => setAuthExpiredNotice(null)}
                                className="text-[11.5px] underline hover:no-underline"
                            >
                                Dismiss
                            </button>
                        </div>
                    </div>
                )}

                {/* Center Workspace + Right Details Drawer */}
                <div className="flex min-h-0 flex-1 overflow-hidden">
                    <main className="m-2.5 flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-2xs">
                        {/* Queue View */}
                        {activeNav === 'queue' ? (
                            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                                <div className="flex h-12 shrink-0 items-center justify-between border-b border-[#E5E7EB] px-4">
                                    <div className="flex items-center gap-2">
                                        <h1 className="text-[14px] font-semibold text-[#111827]">
                                            Download Queue & Pacing Monitor
                                        </h1>
                                        <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[11px] font-medium text-[#4B5563]">
                                            {jobsQuery.data?.jobs.length ?? 0} jobs
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            void queryClient.invalidateQueries({
                                                queryKey: ['jobs'],
                                            })
                                        }
                                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[12px] text-[#5F6368] hover:bg-[#F3F4F6]"
                                    >
                                        <RefreshCw className="h-3.5 w-3.5" />
                                        Refresh
                                    </button>
                                </div>
                                <div className="min-h-0 flex-1 overflow-y-auto">
                                    <QueuePageView
                                        jobs={jobsQuery.data?.jobs ?? []}
                                        onCancelJob={(id) => cancelJobMutation.mutate(id)}
                                        onOpenLocalById={handleOpenLocalById}
                                        onRefreshAuth={() => refreshAuthMutation.mutate()}
                                    />
                                </div>
                            </div>
                        ) : scope === 'local' ? (
                            /* Local Library View */
                            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                                <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[#E5E7EB] px-4">
                                    <div className="flex items-center gap-2">
                                        <Library className="h-4 w-4 text-[#1A73E8]" />
                                        <h1 className="text-[14px] font-semibold text-[#111827]">
                                            {folderLabel}
                                        </h1>
                                        <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[11px] font-medium text-[#4B5563]">
                                            {localTotal} paper{localTotal === 1 ? '' : 's'}
                                        </span>
                                        {isLocalSearchActive && (
                                            <span className="text-[12px] text-[#5F6368]">
                                                matching &ldquo;{debouncedLocalQuery}&rdquo;
                                            </span>
                                        )}
                                    </div>

                                    <div className="flex items-center gap-2">
                                        {!isLocalSearchActive && (
                                            <select
                                                value={filters.localSort}
                                                onChange={(e) =>
                                                    setFilters((prev) => ({
                                                        ...prev,
                                                        localSort: e.target
                                                            .value as SearchFilters['localSort'],
                                                    }))
                                                }
                                                className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[12px] text-[#374151]"
                                            >
                                                <option value="recent">Sort: Recently Added</option>
                                                <option value="year_desc">Sort: Year (Newest)</option>
                                                <option value="citations_desc">
                                                    Sort: Most Cited
                                                </option>
                                                <option value="title_asc">Sort: Title (A–Z)</option>
                                            </select>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => {
                                                void queryClient.invalidateQueries({
                                                    queryKey: ['library'],
                                                });
                                                void queryClient.invalidateQueries({
                                                    queryKey: ['library-summary'],
                                                });
                                            }}
                                            title="Refresh library"
                                            className="rounded-lg p-1.5 text-[#5F6368] hover:bg-[#F3F4F6]"
                                        >
                                            <RefreshCw className="h-3.5 w-3.5" />
                                        </button>
                                    </div>
                                </div>

                                <div className="min-h-0 flex-1 overflow-y-auto">
                                    {localLoading ? (
                                        <div className="flex items-center justify-center py-20 text-[13px] text-[#5F6368]">
                                            <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#1A73E8]" />
                                            Loading library...
                                        </div>
                                    ) : viewMode === 'list' ? (
                                        <PaperListView
                                            papers={localPapers}
                                            selectedId={selectedLocal?.id ?? null}
                                            onSelect={(p) => {
                                                setSelectedRemote(null);
                                                setSelectedLocal(p);
                                            }}
                                            onOpenReader={(p) => setReaderPaper(p)}
                                        />
                                    ) : (
                                        <PaperGridView
                                            papers={localPapers}
                                            selectedId={selectedLocal?.id ?? null}
                                            onSelect={(p) => {
                                                setSelectedRemote(null);
                                                setSelectedLocal(p);
                                            }}
                                            onOpenReader={(p) => setReaderPaper(p)}
                                        />
                                    )}
                                </div>

                                {/* Pagination footer */}
                                {!isLocalSearchActive && totalPages > 1 && (
                                    <div className="flex h-11 shrink-0 items-center justify-between border-t border-[#E5E7EB] px-4 text-[12px] text-[#5F6368]">
                                        <span>
                                            Page {page} of {totalPages}
                                        </span>
                                        <div className="flex items-center gap-1">
                                            <button
                                                type="button"
                                                disabled={page <= 1}
                                                onClick={() => setPage((p) => Math.max(1, p - 1))}
                                                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] px-2.5 py-1 hover:bg-[#F3F4F6] disabled:opacity-40"
                                            >
                                                <ChevronLeft className="h-3.5 w-3.5" />
                                                Prev
                                            </button>
                                            <button
                                                type="button"
                                                disabled={page >= totalPages}
                                                onClick={() =>
                                                    setPage((p) => Math.min(totalPages, p + 1))
                                                }
                                                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] px-2.5 py-1 hover:bg-[#F3F4F6] disabled:opacity-40"
                                            >
                                                Next
                                                <ChevronRight className="h-3.5 w-3.5" />
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        ) : scope === 'online' ? (
                            /* Online Discovery View */
                            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                                <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[#E5E7EB] px-4">
                                    <div className="flex items-center gap-2">
                                        <Compass className="h-4 w-4 text-[#007B83]" />
                                        <h1 className="text-[14px] font-semibold text-[#111827]">
                                            Discover Online
                                        </h1>
                                        <div className="ml-2 flex items-center rounded-full bg-[#F3F4F6] p-0.5 text-[11.5px] font-medium">
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setFilters((f) => ({ ...f, onlineMode: 'all' }))
                                                }
                                                className={`rounded-full px-2.5 py-0.5 transition ${
                                                    filters.onlineMode === 'all'
                                                        ? 'bg-white text-[#1557B0] shadow-2xs'
                                                        : 'text-[#5F6368]'
                                                }`}
                                            >
                                                All Publishers (OpenAlex)
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setFilters((f) => ({
                                                        ...f,
                                                        onlineMode: 'open',
                                                    }))
                                                }
                                                className={`rounded-full px-2.5 py-0.5 transition ${
                                                    filters.onlineMode === 'open'
                                                        ? 'bg-white text-[#007B83] shadow-2xs'
                                                        : 'text-[#5F6368]'
                                                }`}
                                            >
                                                Free Open-Access DBs
                                            </button>
                                        </div>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={handleSubmitSearch}
                                        disabled={!query.trim() || discoverQuery.isFetching}
                                        className="rounded-full bg-[#1A73E8] px-3.5 py-1 text-[12px] font-medium text-white hover:bg-[#1557B0] disabled:opacity-50"
                                    >
                                        {discoverQuery.isFetching ? 'Searching...' : 'Search Now'}
                                    </button>
                                </div>

                                <div className="min-h-0 flex-1 overflow-y-auto">
                                    <RemoteResults
                                        data={discoverQuery.data}
                                        isLoading={discoverQuery.isFetching}
                                        error={discoverQuery.error as Error | null}
                                        selectedId={selectedRemote?.paper.id ?? null}
                                        activeDownloadIds={activeDownloadIds}
                                        onSelect={(cand) => {
                                            setSelectedLocal(null);
                                            setSelectedRemote(cand);
                                        }}
                                        onOpenLocalById={handleOpenLocalById}
                                        onQuickDownload={(cand, authPref) =>
                                            quickDownloadMutation.mutate({
                                                candidates: [cand],
                                                authPreference: authPref,
                                            })
                                        }
                                        onOpenBatchAcquire={(cands) => setAcquireCandidates(cands)}
                                        onSaveMetadataBatch={(cands) =>
                                            quickDownloadMutation.mutate({
                                                candidates: cands,
                                                metadataOnly: true,
                                            })
                                        }
                                    />
                                </div>
                            </div>
                        ) : (
                            /* Unified "Both" Search View */
                            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                                <div className="flex h-12 shrink-0 items-center justify-between border-b border-[#E5E7EB] px-4">
                                    <h1 className="text-[14px] font-semibold text-[#111827]">
                                        Unified Search (My Library + Online Databases)
                                    </h1>
                                    <button
                                        type="button"
                                        onClick={handleSubmitSearch}
                                        disabled={!query.trim() || discoverQuery.isFetching}
                                        className="rounded-full bg-[#1A73E8] px-3.5 py-1 text-[12px] font-medium text-white hover:bg-[#1557B0] disabled:opacity-50"
                                    >
                                        {discoverQuery.isFetching
                                            ? 'Searching Online...'
                                            : 'Search Online'}
                                    </button>
                                </div>

                                <div className="min-h-0 flex-1 overflow-y-auto">
                                    {/* Section 1: Local Matches */}
                                    <div className="border-b border-[#E5E7EB]">
                                        <div className="flex items-center justify-between bg-[#F8FAFD] px-4 py-2 text-[12px] font-semibold text-[#374151]">
                                            <span>In Your Library ({localTotal})</span>
                                        </div>
                                        {localLoading ? (
                                            <div className="py-8 text-center text-[12.5px] text-[#5F6368]">
                                                Searching local library...
                                            </div>
                                        ) : localPapers.length === 0 ? (
                                            <div className="px-4 py-6 text-[12.5px] text-[#6B7280]">
                                                No downloaded papers match your query yet.
                                            </div>
                                        ) : viewMode === 'list' ? (
                                            <PaperListView
                                                papers={localPapers.slice(0, 10)}
                                                selectedId={selectedLocal?.id ?? null}
                                                onSelect={(p) => {
                                                    setSelectedRemote(null);
                                                    setSelectedLocal(p);
                                                }}
                                                onOpenReader={(p) => setReaderPaper(p)}
                                            />
                                        ) : (
                                            <PaperGridView
                                                papers={localPapers.slice(0, 8)}
                                                selectedId={selectedLocal?.id ?? null}
                                                onSelect={(p) => {
                                                    setSelectedRemote(null);
                                                    setSelectedLocal(p);
                                                }}
                                                onOpenReader={(p) => setReaderPaper(p)}
                                            />
                                        )}
                                    </div>

                                    {/* Section 2: Online Matches */}
                                    <div>
                                        <div className="flex items-center justify-between bg-[#F8FAFD] px-4 py-2 text-[12px] font-semibold text-[#374151]">
                                            <span>
                                                Online Academic Databases (
                                                {discoverQuery.data?.candidates.length ?? 0})
                                            </span>
                                        </div>
                                        <RemoteResults
                                            data={discoverQuery.data}
                                            isLoading={discoverQuery.isFetching}
                                            error={discoverQuery.error as Error | null}
                                            selectedId={selectedRemote?.paper.id ?? null}
                                            activeDownloadIds={activeDownloadIds}
                                            onSelect={(cand) => {
                                                setSelectedLocal(null);
                                                setSelectedRemote(cand);
                                            }}
                                            onOpenLocalById={handleOpenLocalById}
                                            onQuickDownload={(cand, authPref) =>
                                                quickDownloadMutation.mutate({
                                                    candidates: [cand],
                                                    authPreference: authPref,
                                                })
                                            }
                                            onOpenBatchAcquire={(cands) =>
                                                setAcquireCandidates(cands)
                                            }
                                            onSaveMetadataBatch={(cands) =>
                                                quickDownloadMutation.mutate({
                                                    candidates: cands,
                                                    metadataOnly: true,
                                                })
                                            }
                                        />
                                    </div>
                                </div>
                            </div>
                        )}
                    </main>

                    {/* Right Google Drive Details Drawer */}
                    {showDetails && activeNav !== 'queue' && (
                        <DetailsDrawer
                            localPaper={selectedLocal}
                            remoteCandidate={selectedRemote}
                            onClose={() => setShowDetails(false)}
                            onOpenReader={(p) => setReaderPaper(p)}
                            onOpenLocalById={handleOpenLocalById}
                            onQuickDownload={(cand, authPref) =>
                                quickDownloadMutation.mutate({
                                    candidates: [cand],
                                    authPreference: authPref,
                                })
                            }
                            onSaveMetadataOnly={(cand) =>
                                quickDownloadMutation.mutate({
                                    candidates: [cand],
                                    metadataOnly: true,
                                })
                            }
                            onDeleted={(id) => {
                                if (selectedLocal?.id === id) setSelectedLocal(null);
                                if (readerPaper?.id === id) setReaderPaper(null);
                            }}
                            onToast={showToast}
                        />
                    )}
                </div>
            </div>

            {/* Full-screen PDF / Text / Markdown / BibTeX Reader */}
            {readerPaper && (
                <PdfReaderModal paper={readerPaper} onClose={() => setReaderPaper(null)} />
            )}

            {/* Import by DOI / URL Modal */}
            {showImportModal && (
                <ImportDoiModal
                    onClose={() => setShowImportModal(false)}
                    onJobCreated={(job) => {
                        queryClient.setQueryData<JobsListResponse>(['jobs'], (prev) =>
                            upsertJobInList(prev, job),
                        );
                        showToast(`Queued download job ${job.id}.`);
                    }}
                />
            )}

            {/* Batch Paced Acquisition Modal */}
            {acquireCandidates && acquireCandidates.length > 0 && (
                <AcquireModal
                    candidates={acquireCandidates}
                    onClose={() => setAcquireCandidates(null)}
                    onJobCreated={(job) => {
                        queryClient.setQueryData<JobsListResponse>(['jobs'], (prev) =>
                            upsertJobInList(prev, job),
                        );
                        showToast(`Started paced download job ${job.id}.`);
                        setActiveNav('queue');
                    }}
                />
            )}

            {/* Floating Google Drive-style Background Download Progress Box */}
            {activeNav !== 'queue' && (
                <FloatingQueueToast
                    jobs={jobsQuery.data?.jobs ?? []}
                    onOpenQueuePage={() => setActiveNav('queue')}
                    onCancelJob={(id) => cancelJobMutation.mutate(id)}
                />
            )}

            {/* Subtle Action Toast */}
            {toast && (
                <div className="fixed bottom-5 left-64 z-50 rounded-xl bg-[#1F2937] px-4 py-2.5 text-[12.5px] font-medium text-white shadow-lg">
                    {toast}
                </div>
            )}
        </div>
    );
}
