import type {
    AuthStatus,
    Discipline,
    DiscoverPresets,
    DiscoverResponse,
    DownloadJob,
    JobsListResponse,
    LibraryListResponse,
    LibraryPaperDetail,
    LibrarySearchResponse,
    LibrarySummary,
    OnlineMode,
    PaperMetadata,
    RemotePaperCandidate,
} from './types';

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, {
        credentials: 'same-origin',
        headers: {
            ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
            ...(init?.headers ?? {}),
        },
        ...init,
    });

    if (!res.ok) {
        let message = `HTTP ${res.status}`;
        try {
            const data = (await res.json()) as { error?: string };
            if (data?.error) message = data.error;
        } catch {
            // keep default status message
        }
        throw new Error(message);
    }

    return (await res.json()) as T;
}

export function getPdfUrl(paperId: string, download = false): string {
    const base = `/api/papers/${encodeURIComponent(paperId)}/pdf`;
    return download ? `${base}?download=1` : base;
}

export async function fetchPaperText(paperId: string): Promise<string> {
    const res = await fetch(`/api/papers/${encodeURIComponent(paperId)}/text`, {
        credentials: 'same-origin',
    });
    if (!res.ok) throw new Error('Extracted text not available for this paper.');
    return res.text();
}

export async function fetchPaperMarkdown(paperId: string): Promise<string> {
    const res = await fetch(`/api/papers/${encodeURIComponent(paperId)}/markdown`, {
        credentials: 'same-origin',
    });
    if (!res.ok) throw new Error('Markdown full text not available for this paper.');
    return res.text();
}

export function fetchLibrary(params: {
    discipline?: string;
    publisher?: string;
    yearFrom?: string;
    yearTo?: string;
    format?: string;
    downloadedOnly?: boolean;
    sort?: string;
    page?: number;
    pageSize?: number;
}): Promise<LibraryListResponse> {
    const sp = new URLSearchParams();
    if (params.discipline && params.discipline !== 'all') sp.set('discipline', params.discipline);
    if (params.publisher) sp.set('publisher', params.publisher);
    if (params.yearFrom) sp.set('yearFrom', params.yearFrom);
    if (params.yearTo) sp.set('yearTo', params.yearTo);
    if (params.format) sp.set('format', params.format);
    if (params.downloadedOnly !== undefined) sp.set('downloadedOnly', String(params.downloadedOnly));
    if (params.sort) sp.set('sort', params.sort);
    if (params.page) sp.set('page', String(params.page));
    if (params.pageSize) sp.set('pageSize', String(params.pageSize));
    return apiFetch<LibraryListResponse>(`/api/library?${sp.toString()}`);
}

export function searchLibrary(params: {
    q: string;
    discipline?: string;
    yearFrom?: string;
    yearTo?: string;
    format?: string;
    downloadedOnly?: boolean;
    limit?: number;
}): Promise<LibrarySearchResponse> {
    const sp = new URLSearchParams();
    if (params.q) sp.set('q', params.q);
    if (params.discipline && params.discipline !== 'all') sp.set('subjects', params.discipline);
    if (params.yearFrom) sp.set('yearFrom', params.yearFrom);
    if (params.yearTo) sp.set('yearTo', params.yearTo);
    if (params.format) sp.set('format', params.format);
    if (params.downloadedOnly !== undefined) sp.set('downloadedOnly', String(params.downloadedOnly));
    sp.set('limit', String(params.limit ?? 50));
    return apiFetch<LibrarySearchResponse>(`/api/library/search?${sp.toString()}`);
}

export function fetchLibrarySummary(downloadedOnly = true): Promise<LibrarySummary> {
    return apiFetch<LibrarySummary>(`/api/library/summary?downloadedOnly=${downloadedOnly}`);
}

export function fetchPaperDetail(paperId: string): Promise<LibraryPaperDetail> {
    return apiFetch<LibraryPaperDetail>(`/api/papers/${encodeURIComponent(paperId)}`);
}

export function patchPaper(
    paperId: string,
    body: { discipline?: Discipline; keywords?: string[]; title?: string },
): Promise<LibraryPaperDetail> {
    return apiFetch<LibraryPaperDetail>(`/api/papers/${encodeURIComponent(paperId)}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
    });
}

export function extractPaperText(paperId: string): Promise<LibraryPaperDetail> {
    return apiFetch<LibraryPaperDetail>(`/api/papers/${encodeURIComponent(paperId)}/extract`, {
        method: 'POST',
    });
}

export function deletePaper(paperId: string): Promise<{ deleted: boolean; id: string }> {
    return apiFetch(`/api/papers/${encodeURIComponent(paperId)}?confirm=true`, {
        method: 'DELETE',
    });
}

export function fetchDiscoverPresets(): Promise<DiscoverPresets> {
    return apiFetch<DiscoverPresets>('/api/discover/presets');
}

export function searchDiscover(params: {
    q: string;
    mode: OnlineMode;
    publishers?: string[];
    sources?: string[];
    disciplines?: string[];
    sort?: 'relevance' | 'citations';
    yearFrom?: string;
    yearTo?: string;
    oaOnly?: boolean;
    limit?: number;
}): Promise<DiscoverResponse> {
    const sp = new URLSearchParams();
    sp.set('q', params.q);
    sp.set('mode', params.mode);
    if (params.publishers && params.publishers.length > 0) {
        sp.set('publishers', params.publishers.join(','));
    }
    if (params.sources && params.sources.length > 0) {
        sp.set('sources', params.sources.join(','));
    }
    if (params.disciplines && params.disciplines.length > 0) {
        const clean = params.disciplines.filter((d) => d !== 'all');
        if (clean.length > 0) sp.set('disciplines', clean.join(','));
    }
    if (params.sort) sp.set('sort', params.sort);
    if (params.yearFrom) sp.set('yearFrom', params.yearFrom);
    if (params.yearTo) sp.set('yearTo', params.yearTo);
    if (params.oaOnly) sp.set('oaOnly', 'true');
    sp.set('limit', String(params.limit ?? 20));
    return apiFetch<DiscoverResponse>(`/api/discover?${sp.toString()}`);
}

export function resolveRemoteTarget(body: {
    doi?: string;
    url?: string;
    discipline?: Discipline;
}): Promise<{ candidate: RemotePaperCandidate }> {
    return apiFetch('/api/discover/resolve', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

export function enqueueDownloadJob(body: {
    targets: Array<{
        paper?: PaperMetadata;
        url?: string;
        doi?: string;
        discipline?: Discipline;
    }>;
    authPreference?: 'auto' | 'open-access-only' | 'ezproxy' | 'shibboleth';
    intervalMinutes?: number;
    jitter?: boolean;
    metadataOnly?: boolean;
}): Promise<{ job: DownloadJob }> {
    return apiFetch('/api/jobs/download', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

export function fetchJobs(): Promise<JobsListResponse> {
    return apiFetch<JobsListResponse>('/api/jobs');
}

export function cancelDownloadJob(jobId: string): Promise<{ job: DownloadJob }> {
    return apiFetch(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
        method: 'POST',
    });
}

export function fetchAuthStatus(refresh = false): Promise<AuthStatus> {
    return apiFetch<AuthStatus>(`/api/system/auth-status${refresh ? '?refresh=1' : ''}`);
}

export function triggerLocalAuthLogin(): Promise<{ started: boolean; message: string }> {
    return apiFetch('/api/system/auth-login', { method: 'POST' });
}

export function formatBytes(bytes?: number): string {
    if (!bytes || bytes <= 0) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatAuthors(authors: Array<{ name: string }>): string {
    if (!authors || authors.length === 0) return 'Unknown author';
    if (authors.length <= 2) return authors.map((a) => a.name).join(', ');
    return `${authors[0]!.name}, ${authors[1]!.name} et al.`;
}
