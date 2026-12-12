import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, statSync, watch, type FSWatcher } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { AppConfig } from '../../config.js';
import { extractPdfTextFromBuffer, extractPdfTextFromFile } from '../../extractors/pdf-text.js';
import {
    buildPaperId,
    normalizeDoi,
    PaperMetadataSchema,
    slugifyTitle,
    type Author,
    type CatalogEntry,
    type Discipline,
    type PaperMetadata,
} from '../../schemas.js';
import { SqliteMetadataStore } from '../../storage/db/sqlite-store.js';
import type {
    DbPaperRow,
    DbQueryParams,
    DbSnippet,
    DuplicateArtifactHit,
    PatchPaperInput,
} from '../../storage/db/types.js';
import { formatBibtex, formatCslJson } from '../../storage/exporters.js';
import { LocalObjectStorage } from '../../storage/object-store/local-store.js';
import { R2ObjectStorage, type R2StorageConfig } from '../../storage/object-store/r2-store.js';
import type { ObjectStorage } from '../../storage/object-store/types.js';
import { PaperRepository } from '../../storage/repository.js';
import type { LocalSearchOptions } from '../../storage/search.js';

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

export interface LibraryPaperDTO {
    id: string;
    metadata: CatalogEntry['metadata'];
    artifacts: CatalogEntry['artifacts'];
    availability: PaperFileAvailability;
    localStatus: 'downloaded_pdf' | 'downloaded_html' | 'metadata_only';
    isUserUploaded?: boolean;
    score?: number;
    matchedFields?: string[];
    matchedTerms?: string[];
    snippets?: DbSnippet[];
}

export interface LibraryPaperDetailDTO extends LibraryPaperDTO {
    bibtex: string;
    cslJson: Record<string, unknown>;
}

export interface LibraryListParams {
    query?: string;
    discipline?: string;
    disciplines?: string[];
    publisher?: string;
    publishers?: string[];
    author?: string;
    keywords?: string[];
    yearFrom?: number;
    yearTo?: number;
    format?: 'pdf' | 'html';
    downloadedOnly?: boolean;
    uploadedOnly?: boolean;
    sort?: 'recent' | 'year_desc' | 'year_asc' | 'citations_desc' | 'title_asc';
    page?: number;
    pageSize?: number;
}

export interface LibrarySummaryDTO {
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

export interface SaveUploadPaperInput {
    pdfBuffer: Buffer;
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

export interface LibraryServiceOptions {
    sqliteDbPath?: string;
    storageObjectDriver?: 'local' | 'r2';
    r2Config?: R2StorageConfig;
    objectStorage?: ObjectStorage;
    dbStore?: SqliteMetadataStore;
}

export class LibraryService extends EventEmitter {
    public readonly repository: PaperRepository;
    public readonly db: SqliteMetadataStore;
    public readonly objectStorage: ObjectStorage;
    private readonly config: AppConfig;
    private watcher: FSWatcher | null = null;
    private reloadTimer: NodeJS.Timeout | null = null;

    constructor(
        config: AppConfig,
        repository?: PaperRepository,
        options?: LibraryServiceOptions,
    ) {
        super();
        this.config = config;
        this.repository =
            repository ??
            new PaperRepository({
                dataDir: config.dataDir,
                papersDir: config.papersDir,
                catalogPath: config.catalogPath,
            });

        const dbPath = options?.sqliteDbPath ?? join(config.dataDir, 'library.db');
        this.db = options?.dbStore ?? new SqliteMetadataStore(dbPath);

        if (options?.objectStorage) {
            this.objectStorage = options.objectStorage;
        } else if (options?.storageObjectDriver === 'r2' && options.r2Config) {
            this.objectStorage = new R2ObjectStorage(options.r2Config);
        } else {
            this.objectStorage = new LocalObjectStorage(config.papersDir);
        }

        // Hydrate & sync SQLite + FTS5 automatically from existing catalog.jsonl
        this.syncFromCatalog({ pruneMissing: false });
    }

    /**
     * Synchronizes any catalog.jsonl entries (e.g. from CLI runs) into SQLite + FTS5.
     */
    public syncFromCatalog(opts?: { pruneMissing?: boolean }): number {
        const entries = this.repository.listEntries();
        return this.db.syncCatalogEntries(entries, {
            dataDir: this.config.dataDir,
            pruneMissing: opts?.pruneMissing ?? false,
        });
    }

    /**
     * Watches `data/catalog.jsonl` so external CLI runs automatically sync into SQLite & the Web UI.
     */
    public startWatching(): void {
        if (this.watcher) return;
        try {
            this.watcher = watch(this.config.dataDir, (_eventType, filename) => {
                if (!filename || filename === 'catalog.jsonl') {
                    if (this.reloadTimer) clearTimeout(this.reloadTimer);
                    this.reloadTimer = setTimeout(() => {
                        this.repository.reloadCatalog();
                        this.syncFromCatalog({ pruneMissing: false });
                        this.emit('updated');
                    }, 300);
                }
            });
            this.watcher.on('error', () => {
                // Ignore transient fs.watch errors on temp atomic renames
            });
        } catch {
            // Watching is best-effort
        }
    }

    public close(): void {
        if (this.reloadTimer) {
            clearTimeout(this.reloadTimer);
            this.reloadTimer = null;
        }
        if (this.watcher) {
            this.watcher.close();
            this.watcher = null;
        }
        this.db.close();
    }

    public notifyUpdated(): void {
        this.repository.reloadCatalog();
        this.syncFromCatalog({ pruneMissing: false });
        this.emit('updated');
    }

    /**
     * Safely resolves a local artifact file path strictly inside `papersDir` (zero path traversal).
     */
    public resolveArtifactFile(
        paperId: string,
        kind: 'pdf' | 'html' | 'text' | 'markdown',
    ): { absPath: string; entry: CatalogEntry; sha256?: string } | null {
        const dbRow = this.db.getPaperById(paperId);
        const entry = dbRow?.entry ?? this.repository.getEntry(paperId);
        if (!entry) return null;

        const paperDir = this.repository.getPaperDir(entry.metadata);
        const pdfArtifact = entry.artifacts.find((a) => a.format === 'pdf');
        const htmlArtifact = entry.artifacts.find((a) => a.format === 'html');

        let candidate: string | undefined;
        let sha256: string | undefined;

        if (kind === 'pdf') {
            candidate = pdfArtifact?.filePath
                ? this.resolveRelativeSafe(pdfArtifact.filePath)
                : join(paperDir, 'paper.pdf');
            sha256 = pdfArtifact?.sha256;
        } else if (kind === 'html') {
            candidate = htmlArtifact?.filePath
                ? this.resolveRelativeSafe(htmlArtifact.filePath)
                : join(paperDir, 'fulltext.html');
            sha256 = htmlArtifact?.sha256;
        } else if (kind === 'text') {
            candidate = pdfArtifact?.extractedTextPath
                ? this.resolveRelativeSafe(pdfArtifact.extractedTextPath)
                : join(paperDir, 'fulltext.txt');
        } else if (kind === 'markdown') {
            candidate = htmlArtifact?.markdownPath
                ? this.resolveRelativeSafe(htmlArtifact.markdownPath)
                : join(paperDir, 'fulltext.md');
        }

        if (!candidate) return null;
        const resolved = resolve(candidate);
        const safeRoot = resolve(this.config.papersDir) + sep;
        if (!resolved.startsWith(safeRoot)) {
            return null;
        }
        if (!existsSync(resolved)) {
            return null;
        }
        return { absPath: resolved, entry, sha256 };
    }

    /**
     * Resolves an artifact key for ObjectStorage streaming (works for both Local FS and Cloudflare R2).
     */
    public resolveArtifactObjectKey(
        paperId: string,
        kind: 'pdf' | 'html' | 'text' | 'markdown',
    ): { key: string; entry: CatalogEntry; sha256?: string } | null {
        if (this.objectStorage.backend === 'local') {
            const local = this.resolveArtifactFile(paperId, kind);
            if (!local) return null;
            return {
                key: relative(resolve(this.config.papersDir), local.absPath),
                entry: local.entry,
                sha256: local.sha256,
            };
        }

        const dbRow = this.db.getPaperById(paperId);
        const entry = dbRow?.entry ?? this.repository.getEntry(paperId);
        if (!entry) return null;
        const pdfArtifact = entry.artifacts.find((a) => a.format === 'pdf');
        const htmlArtifact = entry.artifacts.find((a) => a.format === 'html');

        if (kind === 'pdf' && pdfArtifact?.filePath) {
            return { key: pdfArtifact.filePath, entry, sha256: pdfArtifact.sha256 };
        }
        if (kind === 'html' && htmlArtifact?.filePath) {
            return { key: htmlArtifact.filePath, entry, sha256: htmlArtifact.sha256 };
        }
        if (kind === 'text' && pdfArtifact?.extractedTextPath) {
            return { key: pdfArtifact.extractedTextPath, entry };
        }
        if (kind === 'markdown' && htmlArtifact?.markdownPath) {
            return { key: htmlArtifact.markdownPath, entry };
        }
        return null;
    }

    private resolveRelativeSafe(filePath: string): string {
        return isAbsolute(filePath) ? filePath : resolve(this.config.dataDir, filePath);
    }

    public toPaperDTO(row: DbPaperRow): LibraryPaperDTO {
        const entry = row.entry;
        const pdfArtifact = entry.artifacts.find((a) => a.format === 'pdf');
        const htmlArtifact = entry.artifacts.find((a) => a.format === 'html');

        const isLocalBackend = this.objectStorage.backend === 'local';
        const pdfFile = isLocalBackend ? this.resolveArtifactFile(entry.metadata.id, 'pdf') : null;
        const htmlFile = isLocalBackend ? this.resolveArtifactFile(entry.metadata.id, 'html') : null;
        const textFile = isLocalBackend ? this.resolveArtifactFile(entry.metadata.id, 'text') : null;
        const mdFile = isLocalBackend
            ? this.resolveArtifactFile(entry.metadata.id, 'markdown')
            : null;

        let pdfByteSize = pdfArtifact?.byteSize;
        if (pdfByteSize === undefined && pdfFile) {
            try {
                pdfByteSize = statSync(pdfFile.absPath).size;
            } catch {
                // ignore
            }
        }

        const hasPdf = Boolean(pdfFile || pdfArtifact);
        const hasHtml = Boolean(htmlFile || htmlArtifact);
        const hasText = Boolean(textFile || pdfArtifact?.extractedTextPath);
        const hasMarkdown = Boolean(mdFile || htmlArtifact?.markdownPath);

        const localStatus: LibraryPaperDTO['localStatus'] = hasPdf
            ? 'downloaded_pdf'
            : hasHtml || hasMarkdown
              ? 'downloaded_html'
              : 'metadata_only';

        const latestArtifact = pdfArtifact ?? htmlArtifact;

        return {
            id: entry.metadata.id,
            metadata: entry.metadata,
            artifacts: entry.artifacts,
            availability: {
                hasPdf,
                hasHtml,
                hasText,
                hasMarkdown,
                pdfByteSize,
                pageCount: pdfArtifact?.pageCount,
                needsOcr: pdfArtifact?.needsOcr,
                pdfSha256: pdfArtifact?.sha256,
                downloadedAt: latestArtifact?.downloadedAt,
                authModeUsed: latestArtifact?.authModeUsed,
            },
            localStatus,
            isUserUploaded: row.isUserUploaded,
            score: row.score,
            matchedFields: row.matchedFields,
            snippets: row.snippets,
        };
    }

    public getLocalStatus(
        paperId: string,
    ): 'downloaded_pdf' | 'downloaded_html' | 'metadata_only' | 'not_downloaded' {
        const row = this.db.getPaperById(paperId);
        if (!row) return 'not_downloaded';
        return this.toPaperDTO(row).localStatus;
    }

    public findBySha256(sha256: string): DuplicateArtifactHit | null {
        return this.db.findBySha256(sha256);
    }

    public listPapers(params: LibraryListParams = {}): {
        items: LibraryPaperDTO[];
        total: number;
        page: number;
        pageSize: number;
    } {
        const disciplines = [
            ...(params.disciplines ?? []),
            ...(params.discipline && params.discipline !== 'all' ? [params.discipline] : []),
        ];
        const publishers = [
            ...(params.publishers ?? []),
            ...(params.publisher ? [params.publisher] : []),
        ];

        const dbQuery: DbQueryParams = {
            query: params.query,
            disciplines: disciplines.length > 0 ? disciplines : undefined,
            publishers: publishers.length > 0 ? publishers : undefined,
            author: params.author,
            keywords: params.keywords,
            yearFrom: params.yearFrom,
            yearTo: params.yearTo,
            format: params.format,
            downloadedOnly: params.downloadedOnly ?? true,
            uploadedOnly: params.uploadedOnly,
            sort: params.sort ?? 'recent',
            page: params.page ?? 1,
            pageSize: params.pageSize ?? 50,
        };

        const result = this.db.queryPapers(dbQuery);
        return {
            items: result.items.map((row) => this.toPaperDTO(row)),
            total: result.total,
            page: result.page,
            pageSize: result.pageSize,
        };
    }

    public searchPapers(
        options: LocalSearchOptions & { publishers?: string[]; uploadedOnly?: boolean },
    ): LibraryPaperDTO[] {
        const result = this.db.queryPapers({
            query: options.query,
            keywords: options.keywords,
            disciplines: options.subjects,
            publishers: options.publishers,
            author: options.author,
            yearFrom: options.yearFrom,
            yearTo: options.yearTo,
            downloadedOnly: options.downloadedOnly ?? true,
            uploadedOnly: options.uploadedOnly,
            format: options.format,
            page: 1,
            pageSize: options.limit ?? 50,
        });
        return result.items.map((row) => this.toPaperDTO(row));
    }

    public getPaperDetail(paperId: string): LibraryPaperDetailDTO | null {
        const row = this.db.getPaperById(paperId);
        if (!row) return null;
        const base = this.toPaperDTO(row);
        const bibtex = formatBibtex([row.entry]).trim();
        const cslArr = JSON.parse(formatCslJson([row.entry])) as Array<Record<string, unknown>>;
        return {
            ...base,
            bibtex,
            cslJson: cslArr[0] ?? {},
        };
    }

    public updatePaper(
        paperId: string,
        patch: PatchPaperInput,
    ): LibraryPaperDetailDTO | null {
        const updatedDb = this.db.patchPaper(paperId, patch);
        if (!updatedDb) return null;

        // Keep catalog.jsonl mirror in sync for CLI tools
        this.repository.upsertMetadata(updatedDb.entry.metadata);
        this.emit('updated');
        return this.getPaperDetail(paperId);
    }

    public async extractPaperText(paperId: string): Promise<LibraryPaperDetailDTO | null> {
        const row = this.db.getPaperById(paperId);
        if (!row) return null;

        let extracted;
        if (this.objectStorage.backend === 'local') {
            const pdf = this.resolveArtifactFile(paperId, 'pdf');
            if (!pdf) return null;
            extracted = await extractPdfTextFromFile(pdf.absPath);
        } else {
            const obj = this.resolveArtifactObjectKey(paperId, 'pdf');
            if (!obj) return null;
            const buf = await this.objectStorage.getBuffer(obj.key);
            if (!buf) return null;
            extracted = await extractPdfTextFromBuffer(buf);
        }

        const pdfArtifact = row.entry.artifacts.find((a) => a.format === 'pdf');
        let textPath: string | undefined;

        if (extracted.text.length > 0) {
            if (this.objectStorage.backend === 'local') {
                textPath = this.repository.saveExtractedPdfText(row.entry.metadata, extracted.text);
            } else {
                const yearDir = row.entry.metadata.year
                    ? String(row.entry.metadata.year)
                    : 'undated';
                const slug = slugifyTitle(row.entry.metadata.title, row.entry.metadata.id);
                textPath = `${yearDir}/${slug}/fulltext.txt`;
                await this.objectStorage.putBuffer(
                    textPath,
                    Buffer.from(extracted.text, 'utf8'),
                    'text/plain; charset=utf-8',
                );
            }
        }

        if (pdfArtifact) {
            const updatedArtifact = {
                ...pdfArtifact,
                pageCount: extracted.pageCount,
                needsOcr: extracted.needsOcr,
                extractedTextPath: textPath,
            };
            const nextArtifacts = row.entry.artifacts.map((a) =>
                a.format === 'pdf' ? updatedArtifact : a,
            );
            this.db.upsertPaper({
                metadata: row.entry.metadata,
                artifacts: nextArtifacts,
                fulltext: extracted.text,
                isUserUploaded: row.isUserUploaded,
                storageBackend: this.objectStorage.backend,
            });
            if (this.objectStorage.backend === 'local') {
                this.repository.recordArtifact(paperId, updatedArtifact);
            }
        }

        this.emit('updated');
        return this.getPaperDetail(paperId);
    }

    /**
     * Persists a user-uploaded PDF + metadata into ObjectStorage, extracts text,
     * and indexes immediately into SQLite + FTS5 (and catalog.jsonl for local mode).
     */
    public async saveUploadedPaper(input: SaveUploadPaperInput): Promise<{
        paper: LibraryPaperDetailDTO;
        sha256: string;
    }> {
        const sha256 = createHash('sha256').update(input.pdfBuffer).digest('hex');

        if (!input.overwriteDuplicate) {
            const dupSha = this.db.findBySha256(sha256);
            if (dupSha) {
                const err = new Error(
                    `Duplicate PDF already exists in library: "${dupSha.title}"`,
                ) as Error & { statusCode?: number; existingPaperId?: string };
                err.statusCode = 409;
                err.existingPaperId = dupSha.paperId;
                throw err;
            }
            if (input.doi) {
                const dupDoi = this.db.findByDoi(input.doi);
                if (dupDoi && dupDoi.entry.artifacts.some((a) => a.format === 'pdf')) {
                    const err = new Error(
                        `A paper with DOI ${normalizeDoi(input.doi)} already has a downloaded PDF in your library.`,
                    ) as Error & { statusCode?: number; existingPaperId?: string };
                    err.statusCode = 409;
                    err.existingPaperId = dupDoi.entry.metadata.id;
                    throw err;
                }
            }
        }

        const normalizedDoi = normalizeDoi(input.doi);
        const canonicalUrl =
            input.canonicalUrl?.trim() ||
            (normalizedDoi
                ? `https://doi.org/${normalizedDoi}`
                : `https://local.human-hub.invalid/uploads/${sha256.slice(0, 16)}`);

        const paperId = normalizedDoi
            ? buildPaperId(normalizedDoi, canonicalUrl)
            : `upload:${sha256.slice(0, 16)}`;

        const now = new Date().toISOString();
        const metadata: PaperMetadata = PaperMetadataSchema.parse({
            id: paperId,
            ...(normalizedDoi ? { doi: normalizedDoi } : {}),
            title: input.title,
            authors: input.authors,
            ...(input.year ? { year: input.year } : {}),
            ...(input.venue ? { venue: input.venue } : {}),
            ...(input.volume ? { volume: input.volume } : {}),
            ...(input.issue ? { issue: input.issue } : {}),
            ...(input.pages ? { pages: input.pages } : {}),
            ...(input.publisher ? { publisher: input.publisher } : {}),
            ...(input.abstract ? { abstract: input.abstract } : {}),
            keywords: input.keywords,
            discipline: input.discipline,
            canonicalUrl,
            sourceDatabase: 'User Upload',
            referencedDois: [],
            scrapedAt: now,
        });

        let extractedText = '';
        let pageCount: number | undefined;
        let needsOcr = false;
        try {
            const extraction = await extractPdfTextFromBuffer(input.pdfBuffer);
            extractedText = extraction.text;
            pageCount = extraction.pageCount;
            needsOcr = extraction.needsOcr;
        } catch {
            // Still save the PDF even if text extraction fails on a malformed/scanned PDF
            needsOcr = true;
        }

        const yearDir = metadata.year ? String(metadata.year) : 'undated';
        const slug = slugifyTitle(metadata.title, metadata.id);
        const relPdfKey = `${yearDir}/${slug}/paper.pdf`;
        const relTextKey = `${yearDir}/${slug}/fulltext.txt`;

        let storedPdfPath: string;
        let storedTextPath: string | undefined;

        if (this.objectStorage.backend === 'local') {
            this.repository.upsertMetadata(metadata);
            const paperDir = this.repository.getPaperDir(metadata);
            const absPdfPath = join(paperDir, 'paper.pdf');
            const relToPapers = relative(resolve(this.config.papersDir), absPdfPath);
            await this.objectStorage.putBuffer(relToPapers, input.pdfBuffer, 'application/pdf');
            storedPdfPath = relative(this.config.dataDir, absPdfPath);
            if (extractedText.length > 0) {
                storedTextPath = this.repository.saveExtractedPdfText(metadata, extractedText);
            }
            this.repository.recordArtifact(paperId, {
                paperId,
                format: 'pdf',
                filePath: storedPdfPath,
                sha256,
                byteSize: input.pdfBuffer.byteLength,
                ...(pageCount ? { pageCount } : {}),
                needsOcr,
                ...(storedTextPath ? { extractedTextPath: storedTextPath } : {}),
                downloadedAt: now,
                authModeUsed: 'open-access-only',
            });
        } else {
            storedPdfPath = await this.objectStorage.putBuffer(
                relPdfKey,
                input.pdfBuffer,
                'application/pdf',
            );
            if (extractedText.length > 0) {
                storedTextPath = await this.objectStorage.putBuffer(
                    relTextKey,
                    Buffer.from(extractedText, 'utf8'),
                    'text/plain; charset=utf-8',
                );
            }
        }

        const artifact = {
            paperId,
            format: 'pdf' as const,
            filePath: storedPdfPath,
            sha256,
            byteSize: input.pdfBuffer.byteLength,
            ...(pageCount ? { pageCount } : {}),
            needsOcr,
            ...(storedTextPath ? { extractedTextPath: storedTextPath } : {}),
            downloadedAt: now,
            authModeUsed: 'open-access-only' as const,
        };

        this.db.upsertPaper({
            metadata,
            artifacts: [artifact],
            fulltext: extractedText,
            isUserUploaded: true,
            storageBackend: this.objectStorage.backend,
        });

        this.emit('updated');
        const detail = this.getPaperDetail(paperId);
        if (!detail) {
            throw new Error('Failed to load newly uploaded paper from database.');
        }
        return { paper: detail, sha256 };
    }

    public deletePaper(paperId: string): boolean {
        const deletedDb = this.db.deletePaper(paperId);
        const deletedRepo = this.repository.removePaper(paperId);
        if (deletedDb || deletedRepo) {
            this.emit('updated');
            return true;
        }
        return false;
    }

    public getSummary(downloadedOnly = true): LibrarySummaryDTO {
        return this.db.getSummary(downloadedOnly);
    }

    public exportEntries(filter?: {
        ids?: string[];
        discipline?: string;
        downloadedOnly?: boolean;
    }): {
        bibtex: string;
        cslJson: string;
    } {
        const result = this.db.queryPapers({
            disciplines: filter?.discipline ? [filter.discipline] : undefined,
            downloadedOnly: filter?.downloadedOnly ?? false,
            page: 1,
            pageSize: 10000,
        });
        let entries = result.items.map((r) => r.entry);
        if (filter?.ids && filter.ids.length > 0) {
            const idSet = new Set(filter.ids);
            entries = entries.filter((e) => idSet.has(e.metadata.id));
        }
        return {
            bibtex: formatBibtex(entries),
            cslJson: formatCslJson(entries),
        };
    }
}
