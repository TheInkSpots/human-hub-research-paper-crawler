import type { ArtifactRecord, CatalogEntry, Discipline, PaperMetadata } from '../../schemas.js';

export type DbSortOption = 'recent' | 'year_desc' | 'year_asc' | 'citations_desc' | 'title_asc';

export interface DbQueryParams {
    query?: string;
    disciplines?: string[];
    publishers?: string[];
    author?: string;
    keywords?: string[];
    yearFrom?: number;
    yearTo?: number;
    format?: 'pdf' | 'html';
    downloadedOnly?: boolean;
    uploadedOnly?: boolean;
    sort?: DbSortOption;
    page?: number;
    pageSize?: number;
}

export interface DbSnippet {
    source: 'abstract' | 'fulltext.txt' | 'fulltext.md';
    text: string;
}

export interface DbPaperRow {
    entry: CatalogEntry;
    isUserUploaded: boolean;
    score?: number;
    matchedFields?: string[];
    snippets?: DbSnippet[];
}

export interface DbQueryResult {
    items: DbPaperRow[];
    total: number;
    page: number;
    pageSize: number;
}

export interface DbSummaryResult {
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

export interface UpsertPaperInput {
    metadata: PaperMetadata;
    artifacts?: ArtifactRecord[];
    fulltext?: string;
    isUserUploaded?: boolean;
    storageBackend?: 'local' | 'r2';
}

export interface PatchPaperInput {
    discipline?: Discipline;
    keywords?: string[];
    title?: string;
    publisher?: string;
    venue?: string;
    year?: number;
    abstract?: string;
}

export interface DuplicateArtifactHit {
    paperId: string;
    title: string;
    sha256: string;
    format: 'pdf' | 'html';
}
