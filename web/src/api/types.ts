export type Discipline = 'archaeology' | 'history' | 'philosophy' | 'humanities';
export type SearchScope = 'local' | 'online' | 'unified';
export type OnlineMode = 'all' | 'open';
export type ViewMode = 'list' | 'grid';
export type ActiveNav = 'library' | 'discover' | 'queue';

export interface Author {
    name: string;
    orcid?: string;
    affiliation?: string;
}

export interface PaperMetadata {
    id: string;
    doi?: string;
    title: string;
    authors: Author[];
    year?: number;
    publishedDate?: string;
    venue?: string;
    volume?: string;
    issue?: string;
    pages?: string;
    publisher?: string;
    abstract?: string;
    keywords: string[];
    discipline?: Discipline;
    canonicalUrl: string;
    sourceDatabase: string;
    oaPdfUrl?: string;
    pdfUrl?: string;
    htmlFullTextUrl?: string;
    citationCount?: number;
    referencedDois: string[];
    openalexId?: string;
    scrapedAt: string;
}

export interface ArtifactRecord {
    paperId: string;
    format: 'pdf' | 'html';
    filePath: string;
    sha256: string;
    byteSize: number;
    pageCount?: number;
    needsOcr: boolean;
    extractedTextPath?: string;
    markdownPath?: string;
    downloadedAt: string;
    authModeUsed: string;
}

export interface SearchSnippet {
    source: 'abstract' | 'fulltext.txt' | 'fulltext.md';
    text: string;
}

export interface PaperFileAvailability {
    hasPdf: boolean;
    hasHtml: boolean;
    hasText: boolean;
    hasMarkdown: boolean;
    pdfByteSize?: number;
    pageCount?: number;
    needsOcr?: boolean;
    pdfSha256?: string;
    downloadedAt?: string;
    authModeUsed?: string;
}

export interface LibraryPaper {
    id: string;
    metadata: PaperMetadata;
    artifacts: ArtifactRecord[];
    availability: PaperFileAvailability;
    localStatus: 'downloaded_pdf' | 'downloaded_html' | 'metadata_only';
    isUserUploaded?: boolean;
    score?: number;
    matchedFields?: string[];
    matchedTerms?: string[];
    snippets?: SearchSnippet[];
}

export interface LibraryPaperDetail extends LibraryPaper {
    bibtex: string;
    cslJson: Record<string, unknown>;
}

export interface LibraryListResponse {
    items: LibraryPaper[];
    total: number;
    page: number;
    pageSize: number;
}

export interface LibrarySearchResponse {
    query: string;
    total: number;
    items: LibraryPaper[];
}

export interface LibrarySummary {
    totalPapers: number;
    downloadedPapers: number;
    downloadedPdfs: number;
    downloadedHtmlOnly: number;
    metadataOnly: number;
    totalStorageBytes: number;
    disciplines: Record<string, number>;
    publishers: Array<{ publisher: string; count: number }>;
    years: Array<{ year: number; count: number }>;
    topKeywords: Array<{ keyword: string; count: number }>;
}

export interface UploadInspectResponse {
    sha256: string;
    byteSize: number;
    pageCount?: number;
    needsOcr: boolean;
    duplicateOf: {
        paperId: string;
        title: string;
        sha256: string;
        format: 'pdf' | 'html';
    } | null;
    detectedDoi: string | null;
    suggested: {
        title?: string;
        authors?: Author[];
        year?: number;
        venue?: string;
        publisher?: string;
        volume?: string;
        issue?: string;
        pages?: string;
        doi?: string;
        canonicalUrl?: string;
        discipline?: Discipline;
        abstract?: string;
        keywords?: string[];
    };
}

export interface UploadPaperMetadataInput {
    title: string;
    authors: Author[];
    year?: number;
    discipline: Discipline;
    publisher?: string;
    venue?: string;
    volume?: string;
    issue?: string;
    pages?: string;
    doi?: string;
    canonicalUrl?: string;
    abstract?: string;
    keywords: string[];
    overwriteDuplicate?: boolean;
}

export interface RemotePaperCandidate {
    paper: PaperMetadata;
    localStatus: 'downloaded_pdf' | 'downloaded_html' | 'metadata_only' | 'not_downloaded';
    accessStrategy: 'open_access' | 'cuhk_institutional' | 'needs_unpaywall_check';
    canDownloadNow: boolean;
    blockedReason?: 'cuhk_session_expired' | 'cuhk_not_configured';
}

export interface DiscoverResponse {
    mode: OnlineMode;
    query: string;
    provider: string;
    candidates: RemotePaperCandidate[];
    sourceCounts?: Record<string, number>;
    warnings: string[];
    notices: string[];
}

export interface DiscoverPresets {
    publishers: Array<{ id: string; label: string }>;
    openSources: Array<{
        id: string;
        name: string;
        disciplineFocus: string;
        description: string;
        homepage: string;
    }>;
    defaultOpenSourcesByDiscipline: Record<Discipline, string[]>;
}

export interface AuthStatus {
    ok: boolean;
    proxied: boolean;
    status: string;
    reason?: string;
    authStateExists: boolean;
    checkedAt: string | null;
    checking: boolean;
    loggingIn?: boolean;
    canTriggerLocalLogin: boolean;
    loginUrl?: string;
}

export type JobStatus =
    | 'queued'
    | 'running'
    | 'pacing_wait'
    | 'completed'
    | 'auth_expired'
    | 'cancelled'
    | 'failed';

export type JobItemStatus =
    | 'pending'
    | 'checking_oa'
    | 'downloading'
    | 'pdf_saved'
    | 'html_only'
    | 'skipped_existing'
    | 'paywalled'
    | 'auth_expired'
    | 'cancelled'
    | 'error';

export interface DownloadJobItem {
    index: number;
    paperId: string;
    title: string;
    doi?: string;
    url: string;
    publisher?: string;
    discipline?: Discipline;
    oaPdfUrl?: string;
    authModeUsed?: string;
    status: JobItemStatus;
    durationMs?: number;
    message?: string;
}

export interface DownloadJob {
    id: string;
    createdAt: string;
    startedAt?: string;
    finishedAt?: string;
    status: JobStatus;
    authPreference: 'auto' | 'open-access-only' | 'ezproxy' | 'shibboleth';
    intervalMinutes: number;
    jitter: boolean;
    metadataOnly: boolean;
    estimatedDuration?: string;
    currentIndex: number;
    nextWakeAt?: string;
    nextWaitMs?: number;
    summary: {
        total: number;
        completed: number;
        pdfsDownloaded: number;
        htmlSaved: number;
        skippedExisting: number;
        paywalled: number;
        errors: number;
    };
    error?: string;
    items: DownloadJobItem[];
    logs: string[];
}

export interface JobsListResponse {
    activeCount: number;
    jobs: DownloadJob[];
}
