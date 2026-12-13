import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
    AlertTriangle,
    ChevronLeft,
    ChevronRight,
    Compass,
    FileUp,
    Library,
    Loader2,
    RefreshCw,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
    triggerLocalAuthLogin,
} from './api/client';
import type {
    ActiveNav,
    AuthStatus,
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
import { RemoteResults } from './components/RemoteResults';
import { Sidebar } from './components/Sidebar';
import { type SearchFilters, TopSearchBar } from './components/TopSearchBar';
import { UploadPaperModal } from './components/UploadPaperModal';
import { useTheme } from './hooks/useTheme';

const DEFAULT_FILTERS: SearchFilters = {
    discipline: 'all',
    author: '',
    localPublisher: '',
    yearFrom: '',
    yearTo: '',
    format: '',
    localSort: 'recent',
    onlineMode: 'all',
    onlineSort: 'relevance',
    publishers: [],
    openSources: [],
    oaOnly: false,
    uploadedOnly: false,
    includeMetadataOnly: false,
};

function hasAnyOnlineFacet(f: SearchFilters): boolean {
    return (
        f.discipline !== 'all' ||
        f.publishers.length > 0 ||
        f.openSources.length > 0 ||
        f.author.trim().length > 0 ||
        f.yearFrom.trim().length > 0 ||
        f.yearTo.trim().length > 0 ||
        f.oaOnly
    );
}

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
    const { theme, cycleTheme } = useTheme();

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
    const debouncedAuthor = useDebouncedValue(filters.author.trim(), 250);
    const debouncedLocalPublisher = useDebouncedValue(filters.localPublisher.trim(), 250);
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
    const [showUploadModal, setShowUploadModal] = useState(false);
    const [droppedPdfFile, setDroppedPdfFile] = useState<File | null>(null);
    const [isWindowDraggingPdf, setIsWindowDraggingPdf] = useState(false);
    const [acquireCandidates, setAcquireCandidates] = useState<RemotePaperCandidate[] | null>(null);
    const [authExpiredNotice, setAuthExpiredNotice] = useState<string | null>(null);
    const [toast, setToast] = useState<string | null>(null);

    const showToast = useCallback((msg: string) => {
        setToast(msg);
    }, []);

    useEffect(() => {
        if (!toast) return;
        const t = setTimeout(() => setToast(null), 4000);
        return () => clearTimeout(t);
    }, [toast]);

    // Global drag-and-drop PDF upload overlay
    useEffect(() => {
        let dragCounter = 0;
        const hasFiles = (e: DragEvent) =>
            Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files'));

        const onDragEnter = (e: DragEvent) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            dragCounter += 1;
            setIsWindowDraggingPdf(true);
        };
        const onDragOver = (e: DragEvent) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
        };
        const onDragLeave = (e: DragEvent) => {
            if (!hasFiles(e)) return;
            dragCounter = Math.max(0, dragCounter - 1);
            if (dragCounter === 0) setIsWindowDraggingPdf(false);
        };
        const onDrop = (e: DragEvent) => {
            dragCounter = 0;
            setIsWindowDraggingPdf(false);
            if (showUploadModal) return;
            const dropped = e.dataTransfer?.files?.[0];
            if (!dropped) return;
            e.preventDefault();
            if (
                dropped.type === 'application/pdf' ||
                dropped.name.toLowerCase().endsWith('.pdf')
            ) {
                setDroppedPdfFile(dropped);
                setShowUploadModal(true);
            } else {
                showToast('Only PDF files can be uploaded to the library.');
            }
        };

        window.addEventListener('dragenter', onDragEnter);
        window.addEventListener('dragover', onDragOver);
        window.addEventListener('dragleave', onDragLeave);
        window.addEventListener('drop', onDrop);
        return () => {
            window.removeEventListener('dragenter', onDragEnter);
            window.removeEventListener('dragover', onDragOver);
            window.removeEventListener('dragleave', onDragLeave);
            window.removeEventListener('drop', onDrop);
        };
    }, [showUploadModal, showToast]);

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
        refetchInterval: (q) => (q.state.data?.loggingIn ? 2500 : false),
    });

    const wasLoggingInRef = useRef(false);
    useEffect(() => {
        const data = authStatusQuery.data;
        if (!data) return;
        const currentlyLoggingIn = Boolean(data.loggingIn);
        if (wasLoggingInRef.current && !currentlyLoggingIn) {
            if (data.ok) {
                setAuthExpiredNotice(null);
                void queryClient.invalidateQueries({ queryKey: ['discover'] });
                showToast('CUHK institutional session connected!');
            } else {
                showToast(data.reason ?? 'CUHK login did not complete. Try again when ready.');
            }
        }
        wasLoggingInRef.current = currentlyLoggingIn;
    }, [authStatusQuery.data, queryClient, showToast]);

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
                'CUHK institutional session expired during download. Click "Login via CUHK EZproxy" to reconnect.',
            );
            void queryClient.invalidateQueries({ queryKey: ['auth-status'] });
        });
        es.addEventListener('library:updated', () => {
            void queryClient.invalidateQueries({ queryKey: ['library'] });
            void queryClient.invalidateQueries({ queryKey: ['library-summary'] });
        });

        return () => es.close();
    }, [queryClient]);

    // Local Library Query (browse with facets OR full-text FTS5 search with facets)
    const isLocalSearchActive = debouncedLocalQuery.length > 0;

    const localBrowseQuery = useQuery({
        queryKey: [
            'library',
            'browse',
            filters.discipline,
            debouncedAuthor,
            debouncedLocalPublisher,
            filters.yearFrom,
            filters.yearTo,
            filters.format,
            filters.localSort,
            filters.uploadedOnly,
            filters.includeMetadataOnly,
            page,
        ],
        queryFn: () =>
            fetchLibrary({
                discipline: filters.discipline,
                author: debouncedAuthor || undefined,
                publisher: debouncedLocalPublisher || undefined,
                yearFrom: filters.yearFrom || undefined,
                yearTo: filters.yearTo || undefined,
                format: filters.format || undefined,
                uploadedOnly: filters.uploadedOnly || undefined,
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
            debouncedAuthor,
            debouncedLocalPublisher,
            filters.yearFrom,
            filters.yearTo,
            filters.format,
            filters.uploadedOnly,
            filters.includeMetadataOnly,
        ],
        queryFn: () =>
            searchLibrary({
                q: debouncedLocalQuery,
                discipline: filters.discipline,
                author: debouncedAuthor || undefined,
                publisher: debouncedLocalPublisher || undefined,
                yearFrom: filters.yearFrom || undefined,
                yearTo: filters.yearTo || undefined,
                format: filters.format || undefined,
                uploadedOnly: filters.uploadedOnly || undefined,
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

    const canSubmitOnline = Boolean(query.trim()) || hasAnyOnlineFacet(filters);

    // Online Discovery Query (supports keywords OR facet-only queries!)
    const discoverQuery = useQuery({
        queryKey: ['discover', submittedOnlineRequest],
        queryFn: () => {
            const req = submittedOnlineRequest!;
            return searchDiscover({
                q: req.q || undefined,
                mode: req.filters.onlineMode,
                publishers: req.filters.publishers,
                sources: req.filters.openSources,
                disciplines: req.filters.discipline !== 'all' ? [req.filters.discipline] : [],
                author: req.filters.author.trim() || undefined,
                sort: req.filters.onlineSort,
                yearFrom: req.filters.yearFrom || undefined,
                yearTo: req.filters.yearTo || undefined,
                oaOnly: req.filters.oaOnly,
                limit: 20,
            });
        },
        enabled: Boolean(
            submittedOnlineRequest &&
                (submittedOnlineRequest.q || hasAnyOnlineFacet(submittedOnlineRequest.filters)),
        ),
        retry: false,
    });

    // Mutations: CUHK EZproxy Login, Refresh Auth, Quick Download, Cancel Job
    const loginAuthMutation = useMutation({
        mutationFn: () => triggerLocalAuthLogin(),
        onSuccess: (res) => {
            showToast(res.message);
            if (res.started) {
                queryClient.setQueryData<AuthStatus | undefined>(['auth-status'], (prev) =>
                    prev ? { ...prev, loggingIn: true } : prev,
                );
                void queryClient.invalidateQueries({ queryKey: ['auth-status'] });
            } else if (res.loginUrl) {
                window.open(res.loginUrl, '_blank', 'noopener,noreferrer');
            }
        },
        onError: (err: Error) => showToast(`CUHK login launch failed: ${err.message}`),
    });

    const handleLoginCuhk = useCallback(() => {
        const current = authStatusQuery.data;
        if (current && !current.canTriggerLocalLogin && current.loginUrl) {
            window.open(current.loginUrl, '_blank', 'noopener,noreferrer');
            showToast(
                'Opened CUHK EZproxy login in a new tab. For remote servers, sync cookies via "pnpm run auth:login" locally and click Refresh.',
            );
            return;
        }
        loginAuthMutation.mutate();
    }, [authStatusQuery.data, loginAuthMutation, showToast]);

    const refreshAuthMutation = useMutation({
        mutationFn: () => fetchAuthStatus(true),
        onSuccess: (status) => {
            queryClient.setQueryData(['auth-status'], status);
            void queryClient.invalidateQueries({ queryKey: ['discover'] });
            if (status.ok) {
                setAuthExpiredNotice(null);
                showToast('CUHK institutional session verified.');
            } else if (!status.loggingIn) {
                if (status.canTriggerLocalLogin) {
                    loginAuthMutation.mutate();
                } else if (status.loginUrl) {
                    window.open(status.loginUrl, '_blank', 'noopener,noreferrer');
                    showToast(
                        status.reason ??
                            'CUHK session unverified. Opened CUHK EZproxy login in a new tab.',
                    );
                } else {
                    showToast(
                        status.reason ?? 'CUHK session not active (Free OA still available).',
                    );
                }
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
        setFilters((prev) => ({ ...prev, discipline, uploadedOnly: false }));
    };

    const handleSelectMyUploads = () => {
        setActiveNav('library');
        setScope('local');
        setPage(1);
        setFilters((prev) => ({ ...prev, discipline: 'all', uploadedOnly: true }));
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
            if (!trimmed && !hasAnyOnlineFacet(filters)) {
                showToast(
                    'Enter keywords or choose at least one filter (discipline, author, publisher, or year).',
                );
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
    const folderLabel = filters.uploadedOnly
        ? 'My Library / My Uploads'
        : filters.discipline === 'all'
          ? 'My Library'
          : `My Library / ${filters.discipline.charAt(0).toUpperCase() + filters.discipline.slice(1)}`;

    return (
        <div className="flex h-screen w-screen overflow-hidden bg-[#F8FAFD] text-[#1F2937] dark:bg-[#131314] dark:text-[#E3E3E3]">
            {/* Left Sidebar */}
            <Sidebar
                activeNav={activeNav}
                selectedDiscipline={filters.discipline}
                uploadedOnly={filters.uploadedOnly}
                summary={summaryQuery.data}
                authStatus={authStatusQuery.data}
                activeJobsCount={jobsQuery.data?.activeCount ?? 0}
                refreshingAuth={refreshAuthMutation.isPending}
                loggingInAuth={loginAuthMutation.isPending}
                onSelectLibraryFolder={handleSelectLibraryFolder}
                onSelectMyUploads={handleSelectMyUploads}
                onSelectNav={handleSelectNav}
                onOpenUpload={() => {
                    setDroppedPdfFile(null);
                    setShowUploadModal(true);
                }}
                onOpenImport={() => setShowImportModal(true)}
                onRefreshAuth={() => refreshAuthMutation.mutate()}
                onLoginCuhk={handleLoginCuhk}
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
                    summary={summaryQuery.data}
                    theme={theme}
                    onCycleTheme={cycleTheme}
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
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F5C2C7] bg-[#FCE8E6] px-5 py-2 text-[12.5px] text-[#991B1B] dark:border-[#5C1A1B] dark:bg-[#3C1414] dark:text-[#F28B82]">
                        <div className="flex items-center gap-2">
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            <span>{authExpiredNotice}</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={handleLoginCuhk}
                                className="rounded-full bg-[#1A73E8] px-3 py-1 text-[11.5px] font-medium text-white shadow-2xs hover:bg-[#1557B0] dark:bg-[#8AB4F8] dark:text-[#131314]"
                            >
                                Login via CUHK EZproxy
                            </button>
                            <button
                                type="button"
                                onClick={() => refreshAuthMutation.mutate()}
                                className="rounded-full bg-white px-3 py-1 text-[11.5px] font-medium text-[#991B1B] shadow-2xs hover:bg-[#FEF2F2] dark:bg-[#1E1F20] dark:text-[#F28B82]"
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
                    <main className="m-2.5 flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-2xs dark:border-[#333639] dark:bg-[#1E1F20]">
                        {/* Queue View */}
                        {activeNav === 'queue' ? (
                            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                                <div className="flex h-12 shrink-0 items-center justify-between border-b border-[#E5E7EB] px-4 dark:border-[#333639]">
                                    <div className="flex items-center gap-2">
                                        <h1 className="text-[14px] font-semibold text-[#111827] dark:text-[#E3E3E3]">
                                            Download Queue & Pacing Monitor
                                        </h1>
                                        <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[11px] font-medium text-[#4B5563] dark:bg-[#282A2C] dark:text-[#9AA0A6]">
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
                                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[12px] text-[#5F6368] hover:bg-[#F3F4F6] dark:text-[#9AA0A6] dark:hover:bg-[#282A2C]"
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
                                <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[#E5E7EB] px-4 dark:border-[#333639]">
                                    <div className="flex items-center gap-2">
                                        <Library className="h-4 w-4 text-[#1A73E8] dark:text-[#8AB4F8]" />
                                        <h1 className="text-[14px] font-semibold text-[#111827] dark:text-[#E3E3E3]">
                                            {folderLabel}
                                        </h1>
                                        <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[11px] font-medium text-[#4B5563] dark:bg-[#282A2C] dark:text-[#9AA0A6]">
                                            {localTotal} paper{localTotal === 1 ? '' : 's'}
                                        </span>
                                        {isLocalSearchActive && (
                                            <span className="text-[12px] text-[#5F6368] dark:text-[#9AA0A6]">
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
                                                className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[12px] text-[#374151] dark:border-[#333639] dark:bg-[#131314] dark:text-[#E3E3E3]"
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
                                            className="rounded-lg p-1.5 text-[#5F6368] hover:bg-[#F3F4F6] dark:text-[#9AA0A6] dark:hover:bg-[#282A2C]"
                                        >
                                            <RefreshCw className="h-3.5 w-3.5" />
                                        </button>
                                    </div>
                                </div>

                                <div className="min-h-0 flex-1 overflow-y-auto">
                                    {localLoading ? (
                                        <div className="flex items-center justify-center py-20 text-[13px] text-[#5F6368] dark:text-[#9AA0A6]">
                                            <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#1A73E8] dark:text-[#8AB4F8]" />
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
                                    <div className="flex h-11 shrink-0 items-center justify-between border-t border-[#E5E7EB] px-4 text-[12px] text-[#5F6368] dark:border-[#333639] dark:text-[#9AA0A6]">
                                        <span>
                                            Page {page} of {totalPages}
                                        </span>
                                        <div className="flex items-center gap-1">
                                            <button
                                                type="button"
                                                disabled={page <= 1}
                                                onClick={() => setPage((p) => Math.max(1, p - 1))}
                                                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] px-2.5 py-1 hover:bg-[#F3F4F6] disabled:opacity-40 dark:border-[#333639] dark:hover:bg-[#282A2C]"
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
                                                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] px-2.5 py-1 hover:bg-[#F3F4F6] disabled:opacity-40 dark:border-[#333639] dark:hover:bg-[#282A2C]"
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
                                <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[#E5E7EB] px-4 dark:border-[#333639]">
                                    <div className="flex items-center gap-2">
                                        <Compass className="h-4 w-4 text-[#007B83] dark:text-[#78D9EC]" />
                                        <h1 className="text-[14px] font-semibold text-[#111827] dark:text-[#E3E3E3]">
                                            Discover Online
                                        </h1>
                                        <div className="ml-2 flex items-center rounded-full bg-[#F3F4F6] p-0.5 text-[11.5px] font-medium dark:bg-[#131314]">
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setFilters((f) => ({ ...f, onlineMode: 'all' }))
                                                }
                                                className={`rounded-full px-2.5 py-0.5 transition ${
                                                    filters.onlineMode === 'all'
                                                        ? 'bg-white text-[#1557B0] shadow-2xs dark:bg-[#282A2C] dark:text-[#8AB4F8]'
                                                        : 'text-[#5F6368] dark:text-[#9AA0A6]'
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
                                                        ? 'bg-white text-[#007B83] shadow-2xs dark:bg-[#282A2C] dark:text-[#78D9EC]'
                                                        : 'text-[#5F6368] dark:text-[#9AA0A6]'
                                                }`}
                                            >
                                                Free Open-Access DBs
                                            </button>
                                        </div>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={handleSubmitSearch}
                                        disabled={!canSubmitOnline || discoverQuery.isFetching}
                                        className="rounded-full bg-[#1A73E8] px-3.5 py-1 text-[12px] font-medium text-white hover:bg-[#1557B0] disabled:opacity-50 dark:bg-[#8AB4F8] dark:text-[#131314] dark:hover:bg-[#A8C7FA]"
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
                                <div className="flex h-12 shrink-0 items-center justify-between border-b border-[#E5E7EB] px-4 dark:border-[#333639]">
                                    <h1 className="text-[14px] font-semibold text-[#111827] dark:text-[#E3E3E3]">
                                        Unified Search (My Library + Online Databases)
                                    </h1>
                                    <button
                                        type="button"
                                        onClick={handleSubmitSearch}
                                        disabled={!canSubmitOnline || discoverQuery.isFetching}
                                        className="rounded-full bg-[#1A73E8] px-3.5 py-1 text-[12px] font-medium text-white hover:bg-[#1557B0] disabled:opacity-50 dark:bg-[#8AB4F8] dark:text-[#131314] dark:hover:bg-[#A8C7FA]"
                                    >
                                        {discoverQuery.isFetching
                                            ? 'Searching Online...'
                                            : 'Search Online'}
                                    </button>
                                </div>

                                <div className="min-h-0 flex-1 overflow-y-auto">
                                    {/* Section 1: Local Matches */}
                                    <div className="border-b border-[#E5E7EB] dark:border-[#333639]">
                                        <div className="flex items-center justify-between bg-[#F8FAFD] px-4 py-2 text-[12px] font-semibold text-[#374151] dark:bg-[#131314]/60 dark:text-[#C4C7C5]">
                                            <span>In Your Library ({localTotal})</span>
                                        </div>
                                        {localLoading ? (
                                            <div className="py-8 text-center text-[12.5px] text-[#5F6368] dark:text-[#9AA0A6]">
                                                Searching local library...
                                            </div>
                                        ) : localPapers.length === 0 ? (
                                            <div className="px-4 py-6 text-[12.5px] text-[#6B7280] dark:text-[#9AA0A6]">
                                                No downloaded papers match your filters yet.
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
                                        <div className="flex items-center justify-between bg-[#F8FAFD] px-4 py-2 text-[12px] font-semibold text-[#374151] dark:bg-[#131314]/60 dark:text-[#C4C7C5]">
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

            {/* Global PDF Drop Overlay */}
            {isWindowDraggingPdf && !showUploadModal && (
                <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#1A73E8]/15 backdrop-blur-[2px]">
                    <div className="flex flex-col items-center gap-2 rounded-3xl border-2 border-dashed border-[#1A73E8] bg-white/95 px-10 py-8 text-center shadow-2xl dark:border-[#8AB4F8] dark:bg-[#1E1F20]/95">
                        <FileUp className="h-10 w-10 text-[#1A73E8] dark:text-[#8AB4F8]" />
                        <p className="text-[15px] font-semibold text-[#111827] dark:text-[#E3E3E3]">
                            Drop PDF anywhere to upload
                        </p>
                        <p className="text-[12.5px] text-[#5F6368] dark:text-[#9AA0A6]">
                            Metadata & full-text search index will be extracted automatically
                        </p>
                    </div>
                </div>
            )}

            {/* Full-screen PDF / Text / Markdown / BibTeX Reader */}
            {readerPaper && (
                <PdfReaderModal paper={readerPaper} onClose={() => setReaderPaper(null)} />
            )}

            {/* Upload Local PDF & Metadata Modal */}
            {showUploadModal && (
                <UploadPaperModal
                    initialFile={droppedPdfFile}
                    summary={summaryQuery.data}
                    onClose={() => {
                        setShowUploadModal(false);
                        setDroppedPdfFile(null);
                    }}
                    onUploaded={(paper) => {
                        setSelectedRemote(null);
                        setSelectedLocal(paper);
                        setActiveNav('library');
                        setScope('local');
                        showToast(`Uploaded "${paper.metadata.title}" and indexed for search.`);
                    }}
                    onOpenExisting={handleOpenLocalById}
                />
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
                <div className="fixed bottom-5 left-64 z-50 rounded-xl bg-[#1F2937] px-4 py-2.5 text-[12.5px] font-medium text-white shadow-lg dark:border dark:border-[#3C4043] dark:bg-[#282A2C]">
                    {toast}
                </div>
            )}
        </div>
    );
}
