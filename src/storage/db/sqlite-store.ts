import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import {
    ArtifactRecordSchema,
    normalizeDoi,
    PaperMetadataSchema,
    type ArtifactRecord,
    type Author,
    type CatalogEntry,
    type Discipline,
} from '../../schemas.js';
import { normalizeFold, SCHEMA_V1_SQL } from './schema.js';
import type {
    DbPaperRow,
    DbQueryParams,
    DbQueryResult,
    DbSnippet,
    DbSummaryResult,
    DuplicateArtifactHit,
    PatchPaperInput,
    UpsertPaperInput,
} from './types.js';

/**
 * Sanitizes free-text user queries into a safe FTS5 MATCH expression.
 * Each token is double-quoted with prefix matching (`"token"*`) and combined with AND
 * so special characters like `:`, `-`, `(`, `*`, or quotes never cause FTS5 syntax errors.
 */
export function buildFts5Query(raw: string): string {
    const cleaned = normalizeFold(raw)
        .replace(/["'`()[\]{}:;*+^~\\/?!@#$%&=<>|,]/g, ' ')
        .trim();
    if (!cleaned) return '';
    const tokens = cleaned
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length > 0)
        .slice(0, 12);
    if (tokens.length === 0) return '';
    return tokens.map((t) => `"${t}"*`).join(' AND ');
}

function computeLocalStatus(
    artifacts: ArtifactRecord[],
): 'downloaded_pdf' | 'downloaded_html' | 'metadata_only' {
    if (artifacts.some((a) => a.format === 'pdf')) return 'downloaded_pdf';
    if (artifacts.some((a) => a.format === 'html')) return 'downloaded_html';
    return 'metadata_only';
}

function resolveTextContent(
    artifacts: ArtifactRecord[],
    dataDir?: string,
): string {
    for (const art of artifacts) {
        const candidates = [art.extractedTextPath, art.markdownPath].filter(Boolean) as string[];
        for (const p of candidates) {
            const abs = isAbsolute(p) ? p : dataDir ? join(dataDir, '..', p) : p;
            const alt = dataDir && !isAbsolute(p) ? join(dataDir, p) : undefined;
            for (const pathToTry of [abs, alt]) {
                if (pathToTry && existsSync(pathToTry)) {
                    try {
                        // Cap indexed fulltext at 250 KB per paper for crisp FTS5 performance
                        return readFileSync(pathToTry, 'utf8').slice(0, 250_000);
                    } catch {
                        // ignore unreadable text file
                    }
                }
            }
        }
    }
    return '';
}

interface RawPaperDbRow {
    id: string;
    doi: string | null;
    title: string;
    year: number | null;
    published_date: string | null;
    venue: string | null;
    volume: string | null;
    issue: string | null;
    pages: string | null;
    publisher: string | null;
    abstract: string | null;
    discipline: string | null;
    canonical_url: string;
    source_database: string;
    oa_pdf_url: string | null;
    pdf_url: string | null;
    html_fulltext_url: string | null;
    citation_count: number | null;
    openalex_id: string | null;
    referenced_dois: string;
    local_status: string;
    is_user_uploaded: number;
    scraped_at: string;
    rank_score?: number;
    fulltext_snippet?: string | null;
    abstract_snippet?: string | null;
}

interface RawAuthorRow {
    paper_id: string;
    name: string;
    orcid: string | null;
    affiliation: string | null;
}

interface RawKeywordRow {
    paper_id: string;
    keyword: string;
}

interface RawArtifactRow {
    paper_id: string;
    format: string;
    storage_backend: string;
    file_path: string;
    sha256: string;
    byte_size: number;
    page_count: number | null;
    needs_ocr: number;
    extracted_text_path: string | null;
    markdown_path: string | null;
    downloaded_at: string;
    auth_mode_used: string;
}

/**
 * High-performance local SQLite 3 + FTS5 metadata & full-text search store.
 * Powered by Node 22 built-in `node:sqlite` (zero native C++ addon compilation).
 */
export class SqliteMetadataStore {
    public readonly dbPath: string;
    private readonly db: DatabaseSync;

    constructor(dbPath: string) {
        this.dbPath = dbPath;
        if (dbPath !== ':memory:') {
            mkdirSync(dirname(dbPath), { recursive: true });
        }
        this.db = new DatabaseSync(dbPath);
        this.initSchema();
    }

    private initSchema(): void {
        if (this.dbPath !== ':memory:') {
            this.db.exec('PRAGMA journal_mode = WAL;');
            this.db.exec('PRAGMA synchronous = NORMAL;');
            this.db.exec('PRAGMA busy_timeout = 5000;');
        }
        this.db.exec(SCHEMA_V1_SQL);
        this.db
            .prepare('INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)')
            .run(1);
    }

    public close(): void {
        this.db.close();
    }

    public countPapers(): number {
        const row = this.db.prepare('SELECT COUNT(*) AS cnt FROM papers').get() as
            | { cnt: number }
            | undefined;
        return Number(row?.cnt ?? 0);
    }

    public upsertPaper(input: UpsertPaperInput): void {
        const meta = PaperMetadataSchema.parse(input.metadata);
        const artifacts = (input.artifacts ?? []).map((a) => ArtifactRecordSchema.parse(a));
        const normalizedDoi = normalizeDoi(meta.doi) ?? null;
        const localStatus = computeLocalStatus(artifacts);
        const now = new Date().toISOString();

        this.db.exec('BEGIN IMMEDIATE');
        try {
            // Preserve existing fulltext / artifacts if caller only updates metadata
            const existingRow = this.db
                .prepare('SELECT is_user_uploaded FROM papers WHERE id = ?')
                .get(meta.id) as { is_user_uploaded: number } | undefined;
            const isUserUploaded =
                input.isUserUploaded !== undefined
                    ? input.isUserUploaded
                        ? 1
                        : 0
                    : existingRow?.is_user_uploaded ?? 0;

            this.db
                .prepare(
                    `INSERT INTO papers (
                        id, doi, title, title_norm, year, published_date, venue,
                        volume, issue, pages, publisher, publisher_norm, abstract,
                        discipline, canonical_url, source_database, oa_pdf_url, pdf_url,
                        html_fulltext_url, citation_count, openalex_id, referenced_dois,
                        local_status, is_user_uploaded, scraped_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        doi = COALESCE(excluded.doi, papers.doi),
                        title = excluded.title,
                        title_norm = excluded.title_norm,
                        year = COALESCE(excluded.year, papers.year),
                        published_date = COALESCE(excluded.published_date, papers.published_date),
                        venue = COALESCE(excluded.venue, papers.venue),
                        volume = COALESCE(excluded.volume, papers.volume),
                        issue = COALESCE(excluded.issue, papers.issue),
                        pages = COALESCE(excluded.pages, papers.pages),
                        publisher = COALESCE(excluded.publisher, papers.publisher),
                        publisher_norm = COALESCE(excluded.publisher_norm, papers.publisher_norm),
                        abstract = COALESCE(excluded.abstract, papers.abstract),
                        discipline = COALESCE(excluded.discipline, papers.discipline),
                        canonical_url = excluded.canonical_url,
                        source_database = excluded.source_database,
                        oa_pdf_url = COALESCE(excluded.oa_pdf_url, papers.oa_pdf_url),
                        pdf_url = COALESCE(excluded.pdf_url, papers.pdf_url),
                        html_fulltext_url = COALESCE(excluded.html_fulltext_url, papers.html_fulltext_url),
                        citation_count = COALESCE(excluded.citation_count, papers.citation_count),
                        openalex_id = COALESCE(excluded.openalex_id, papers.openalex_id),
                        referenced_dois = excluded.referenced_dois,
                        local_status = excluded.local_status,
                        is_user_uploaded = excluded.is_user_uploaded,
                        scraped_at = excluded.scraped_at,
                        updated_at = excluded.updated_at`,
                )
                .run(
                    meta.id,
                    normalizedDoi,
                    meta.title,
                    normalizeFold(meta.title),
                    meta.year ?? null,
                    meta.publishedDate ?? null,
                    meta.venue ?? null,
                    meta.volume ?? null,
                    meta.issue ?? null,
                    meta.pages ?? null,
                    meta.publisher ?? null,
                    meta.publisher ? normalizeFold(meta.publisher) : null,
                    meta.abstract ?? null,
                    meta.discipline ?? null,
                    meta.canonicalUrl,
                    meta.sourceDatabase,
                    meta.oaPdfUrl ?? null,
                    meta.pdfUrl ?? null,
                    meta.htmlFullTextUrl ?? null,
                    meta.citationCount ?? null,
                    meta.openalexId ?? null,
                    JSON.stringify(meta.referencedDois ?? []),
                    localStatus,
                    isUserUploaded,
                    meta.scrapedAt,
                    now,
                );

            // Replace authors
            this.db.prepare('DELETE FROM paper_authors WHERE paper_id = ?').run(meta.id);
            const insertAuthor = this.db.prepare(
                `INSERT INTO paper_authors (paper_id, position, name, name_norm, orcid, affiliation)
                 VALUES (?, ?, ?, ?, ?, ?)`,
            );
            meta.authors.forEach((a, idx) => {
                insertAuthor.run(
                    meta.id,
                    idx,
                    a.name,
                    normalizeFold(a.name),
                    a.orcid ?? null,
                    a.affiliation ?? null,
                );
            });

            // Replace keywords
            this.db.prepare('DELETE FROM paper_keywords WHERE paper_id = ?').run(meta.id);
            const insertKw = this.db.prepare(
                `INSERT OR IGNORE INTO paper_keywords (paper_id, keyword, keyword_norm)
                 VALUES (?, ?, ?)`,
            );
            for (const kw of meta.keywords) {
                const norm = normalizeFold(kw);
                if (norm) insertKw.run(meta.id, kw, norm);
            }

            // Replace artifacts when provided
            if (input.artifacts !== undefined) {
                this.db.prepare('DELETE FROM artifacts WHERE paper_id = ?').run(meta.id);
                const insertArt = this.db.prepare(
                    `INSERT INTO artifacts (
                        paper_id, format, storage_backend, file_path, sha256,
                        byte_size, page_count, needs_ocr, extracted_text_path,
                        markdown_path, downloaded_at, auth_mode_used
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                );
                const backend = input.storageBackend ?? 'local';
                for (const art of artifacts) {
                    insertArt.run(
                        meta.id,
                        art.format,
                        backend,
                        art.filePath,
                        art.sha256,
                        art.byteSize,
                        art.pageCount ?? null,
                        art.needsOcr ? 1 : 0,
                        art.extractedTextPath ?? null,
                        art.markdownPath ?? null,
                        art.downloadedAt,
                        art.authModeUsed,
                    );
                }
            }

            // Refresh FTS5 row (preserve existing fulltext if not passed)
            let fulltext = input.fulltext;
            if (fulltext === undefined) {
                const prevFts = this.db
                    .prepare('SELECT fulltext FROM papers_fts WHERE paper_id = ?')
                    .get(meta.id) as { fulltext?: string } | undefined;
                fulltext = prevFts?.fulltext ?? '';
            }

            this.db.prepare('DELETE FROM papers_fts WHERE paper_id = ?').run(meta.id);
            this.db
                .prepare(
                    `INSERT INTO papers_fts (
                        paper_id, title, authors_text, abstract, keywords_text, venue, publisher, fulltext
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(
                    meta.id,
                    meta.title,
                    meta.authors.map((a) => a.name).join(' '),
                    meta.abstract ?? '',
                    meta.keywords.join(' '),
                    meta.venue ?? '',
                    meta.publisher ?? '',
                    fulltext,
                );

            this.db.exec('COMMIT');
        } catch (err) {
            this.db.exec('ROLLBACK');
            throw err;
        }
    }

    /**
     * Synchronizes a batch of CatalogEntries (e.g. migrating from `data/catalog.jsonl`
     * or syncing external CLI updates into SQLite + FTS5).
     */
    public syncCatalogEntries(
        entries: CatalogEntry[],
        options?: { dataDir?: string; pruneMissing?: boolean },
    ): number {
        let synced = 0;
        const incomingIds = new Set<string>();
        for (const entry of entries) {
            incomingIds.add(entry.metadata.id);
            const fulltext = resolveTextContent(entry.artifacts, options?.dataDir);
            this.upsertPaper({
                metadata: entry.metadata,
                artifacts: entry.artifacts,
                fulltext,
            });
            synced += 1;
        }

        if (options?.pruneMissing) {
            const existingRows = this.db.prepare('SELECT id FROM papers').all() as Array<{
                id: string;
            }>;
            for (const row of existingRows) {
                if (!incomingIds.has(row.id)) {
                    this.deletePaper(row.id);
                }
            }
        }
        return synced;
    }

    public updateFulltext(paperId: string, fulltext: string): void {
        const existing = this.getPaperById(paperId);
        if (!existing) return;
        this.upsertPaper({
            metadata: existing.entry.metadata,
            artifacts: existing.entry.artifacts,
            fulltext: fulltext.slice(0, 250_000),
            isUserUploaded: existing.isUserUploaded,
        });
    }

    public patchPaper(paperId: string, patch: PatchPaperInput): DbPaperRow | null {
        const existing = this.getPaperById(paperId);
        if (!existing) return null;

        const nextMeta = PaperMetadataSchema.parse({
            ...existing.entry.metadata,
            ...(patch.discipline !== undefined ? { discipline: patch.discipline } : {}),
            ...(patch.keywords !== undefined ? { keywords: patch.keywords } : {}),
            ...(patch.title !== undefined ? { title: patch.title } : {}),
            ...(patch.publisher !== undefined ? { publisher: patch.publisher } : {}),
            ...(patch.venue !== undefined ? { venue: patch.venue } : {}),
            ...(patch.year !== undefined ? { year: patch.year } : {}),
            ...(patch.abstract !== undefined ? { abstract: patch.abstract } : {}),
        });

        this.upsertPaper({
            metadata: nextMeta,
            artifacts: existing.entry.artifacts,
            isUserUploaded: existing.isUserUploaded,
        });

        return this.getPaperById(paperId);
    }

    public deletePaper(paperId: string): boolean {
        this.db.exec('BEGIN IMMEDIATE');
        try {
            this.db.prepare('DELETE FROM papers_fts WHERE paper_id = ?').run(paperId);
            const info = this.db.prepare('DELETE FROM papers WHERE id = ?').run(paperId);
            this.db.exec('COMMIT');
            return Number(info.changes) > 0;
        } catch (err) {
            this.db.exec('ROLLBACK');
            throw err;
        }
    }

    public findBySha256(sha256: string): DuplicateArtifactHit | null {
        const row = this.db
            .prepare(
                `SELECT a.paper_id, p.title, a.sha256, a.format
                 FROM artifacts a
                 JOIN papers p ON p.id = a.paper_id
                 WHERE a.sha256 = ?
                 LIMIT 1`,
            )
            .get(sha256) as
            | { paper_id: string; title: string; sha256: string; format: 'pdf' | 'html' }
            | undefined;

        if (!row) return null;
        return {
            paperId: row.paper_id,
            title: row.title,
            sha256: row.sha256,
            format: row.format,
        };
    }

    public findByDoi(rawDoi: string): DbPaperRow | null {
        const norm = normalizeDoi(rawDoi);
        if (!norm) return null;
        const row = this.db
            .prepare('SELECT id FROM papers WHERE doi = ? LIMIT 1')
            .get(norm) as { id: string } | undefined;
        if (!row) return null;
        return this.getPaperById(row.id);
    }

    public getPaperById(paperId: string): DbPaperRow | null {
        const row = this.db
            .prepare('SELECT * FROM papers WHERE id = ? LIMIT 1')
            .get(paperId) as RawPaperDbRow | undefined;
        if (!row) return null;
        return this.hydrateRows([row])[0] ?? null;
    }

    public queryPapers(params: DbQueryParams = {}): DbQueryResult {
        const page = Math.max(1, params.page ?? 1);
        const pageSize = Math.min(200, Math.max(1, params.pageSize ?? 50));
        const offset = (page - 1) * pageSize;

        const ftsExpr = params.query ? buildFts5Query(params.query) : '';
        const whereClauses: string[] = [];
        const bindValues: SQLInputValue[] = [];

        let fromSql = 'FROM papers p';
        let selectExtra = '';

        if (ftsExpr) {
            fromSql = 'FROM papers p JOIN papers_fts ON papers_fts.paper_id = p.id';
            selectExtra = `,
                bm25(papers_fts, 0.0, 10.0, 6.0, 4.0, 5.0, 2.0, 2.0, 1.5) AS rank_score,
                snippet(papers_fts, 7, '', '', '…', 24) AS fulltext_snippet,
                snippet(papers_fts, 3, '', '', '…', 24) AS abstract_snippet`;
            whereClauses.push('papers_fts MATCH ?');
            bindValues.push(ftsExpr);
        }

        if (params.downloadedOnly !== false) {
            whereClauses.push("p.local_status IN ('downloaded_pdf', 'downloaded_html')");
        }

        if (params.uploadedOnly) {
            whereClauses.push('p.is_user_uploaded = 1');
        }

        if (params.format === 'pdf') {
            whereClauses.push("p.local_status = 'downloaded_pdf'");
        } else if (params.format === 'html') {
            whereClauses.push(
                "EXISTS (SELECT 1 FROM artifacts a WHERE a.paper_id = p.id AND a.format = 'html')",
            );
        }

        const disciplines = (params.disciplines ?? [])
            .map((d) => d.trim().toLowerCase())
            .filter((d) => d && d !== 'all');
        if (disciplines.length > 0) {
            const placeholders = disciplines.map(() => '?').join(', ');
            whereClauses.push(`p.discipline IN (${placeholders})`);
            bindValues.push(...disciplines);
        }

        const publishers = (params.publishers ?? [])
            .map((pub) => normalizeFold(pub))
            .filter(Boolean);
        if (publishers.length > 0) {
            const pubOr = publishers
                .map(() => "(p.publisher_norm LIKE ? OR LOWER(COALESCE(p.venue, '')) LIKE ?)")
                .join(' OR ');
            whereClauses.push(`(${pubOr})`);
            for (const pub of publishers) {
                bindValues.push(`%${pub}%`, `%${pub}%`);
            }
        }

        if (params.author && params.author.trim()) {
            const authorNorm = normalizeFold(params.author);
            whereClauses.push(
                'EXISTS (SELECT 1 FROM paper_authors pa WHERE pa.paper_id = p.id AND pa.name_norm LIKE ?)',
            );
            bindValues.push(`%${authorNorm}%`);
        }

        const keywords = (params.keywords ?? [])
            .map((k) => normalizeFold(k))
            .filter(Boolean);
        if (keywords.length > 0) {
            for (const kw of keywords) {
                whereClauses.push(
                    'EXISTS (SELECT 1 FROM paper_keywords pk WHERE pk.paper_id = p.id AND pk.keyword_norm LIKE ?)',
                );
                bindValues.push(`%${kw}%`);
            }
        }

        if (params.yearFrom !== undefined) {
            whereClauses.push('p.year >= ?');
            bindValues.push(params.yearFrom);
        }
        if (params.yearTo !== undefined) {
            whereClauses.push('p.year <= ?');
            bindValues.push(params.yearTo);
        }

        const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

        const countRow = this.db
            .prepare(`SELECT COUNT(*) AS cnt ${fromSql} ${whereSql}`)
            .get(...bindValues) as { cnt: number } | undefined;
        const total = Number(countRow?.cnt ?? 0);

        let orderBySql: string;
        if (ftsExpr && (!params.sort || params.sort === 'recent')) {
            orderBySql = 'ORDER BY rank_score ASC, p.citation_count DESC, p.year DESC';
        } else {
            switch (params.sort) {
                case 'year_desc':
                    orderBySql = 'ORDER BY COALESCE(p.year, 0) DESC, p.updated_at DESC';
                    break;
                case 'year_asc':
                    orderBySql = 'ORDER BY COALESCE(p.year, 9999) ASC, p.title_norm ASC';
                    break;
                case 'citations_desc':
                    orderBySql = 'ORDER BY COALESCE(p.citation_count, -1) DESC, p.year DESC';
                    break;
                case 'title_asc':
                    orderBySql = 'ORDER BY p.title_norm ASC';
                    break;
                case 'recent':
                default:
                    orderBySql = 'ORDER BY p.updated_at DESC, p.scraped_at DESC';
                    break;
            }
        }

        const rows = this.db
            .prepare(`SELECT p.*${selectExtra} ${fromSql} ${whereSql} ${orderBySql} LIMIT ? OFFSET ?`)
            .all(...bindValues, pageSize, offset) as unknown as RawPaperDbRow[];

        return {
            items: this.hydrateRows(rows, params.query),
            total,
            page,
            pageSize,
        };
    }

    public getSummary(downloadedOnly = true): DbSummaryResult {
        const totals = this.db
            .prepare(
                `SELECT
                    COUNT(*) AS totalPapers,
                    SUM(CASE WHEN local_status IN ('downloaded_pdf', 'downloaded_html') THEN 1 ELSE 0 END) AS downloadedPapers,
                    SUM(CASE WHEN local_status = 'downloaded_pdf' THEN 1 ELSE 0 END) AS downloadedPdfs,
                    SUM(CASE WHEN local_status = 'downloaded_html' THEN 1 ELSE 0 END) AS downloadedHtmlOnly,
                    SUM(CASE WHEN local_status = 'metadata_only' THEN 1 ELSE 0 END) AS metadataOnly
                 FROM papers`,
            )
            .get() as Record<string, number | null>;

        const storageRow = this.db
            .prepare('SELECT COALESCE(SUM(byte_size), 0) AS totalBytes FROM artifacts')
            .get() as { totalBytes: number };

        const statusFilter = downloadedOnly
            ? "WHERE local_status IN ('downloaded_pdf', 'downloaded_html')"
            : '';

        const discRows = this.db
            .prepare(
                `SELECT COALESCE(discipline, 'humanities') AS disc, COUNT(*) AS cnt
                 FROM papers ${statusFilter}
                 GROUP BY disc`,
            )
            .all() as Array<{ disc: string; cnt: number }>;
        const disciplines: Record<string, number> = {};
        for (const r of discRows) {
            disciplines[r.disc] = Number(r.cnt);
        }

        const pubRows = this.db
            .prepare(
                `SELECT publisher, COUNT(*) AS cnt
                 FROM papers
                 ${statusFilter ? `${statusFilter} AND` : 'WHERE'} publisher IS NOT NULL AND publisher != ''
                 GROUP BY publisher
                 ORDER BY cnt DESC, publisher ASC
                 LIMIT 25`,
            )
            .all() as Array<{ publisher: string; cnt: number }>;

        const yearRows = this.db
            .prepare(
                `SELECT year, COUNT(*) AS cnt
                 FROM papers
                 ${statusFilter ? `${statusFilter} AND` : 'WHERE'} year IS NOT NULL
                 GROUP BY year
                 ORDER BY year DESC`,
            )
            .all() as Array<{ year: number; cnt: number }>;

        const kwRows = this.db
            .prepare(
                `SELECT pk.keyword, COUNT(*) AS cnt
                 FROM paper_keywords pk
                 JOIN papers p ON p.id = pk.paper_id
                 ${downloadedOnly ? "WHERE p.local_status IN ('downloaded_pdf', 'downloaded_html')" : ''}
                 GROUP BY pk.keyword_norm
                 ORDER BY cnt DESC, pk.keyword ASC
                 LIMIT 30`,
            )
            .all() as Array<{ keyword: string; cnt: number }>;

        return {
            totalPapers: Number(totals.totalPapers ?? 0),
            downloadedPapers: Number(totals.downloadedPapers ?? 0),
            downloadedPdfs: Number(totals.downloadedPdfs ?? 0),
            downloadedHtmlOnly: Number(totals.downloadedHtmlOnly ?? 0),
            metadataOnly: Number(totals.metadataOnly ?? 0),
            totalStorageBytes: Number(storageRow.totalBytes ?? 0),
            disciplines,
            publishers: pubRows.map((r) => ({ publisher: r.publisher, count: Number(r.cnt) })),
            years: yearRows.map((r) => ({ year: Number(r.year), count: Number(r.cnt) })),
            topKeywords: kwRows.map((r) => ({ keyword: r.keyword, count: Number(r.cnt) })),
        };
    }

    private hydrateRows(rows: RawPaperDbRow[], rawQuery?: string): DbPaperRow[] {
        if (rows.length === 0) return [];
        const ids = rows.map((r) => r.id);
        const placeholders = ids.map(() => '?').join(', ');

        const queryTokens = rawQuery
            ? normalizeFold(rawQuery)
                  .split(/\s+/)
                  .map((t) => t.trim())
                  .filter(Boolean)
            : [];

        const authorRows = this.db
            .prepare(
                `SELECT paper_id, name, orcid, affiliation
                 FROM paper_authors
                 WHERE paper_id IN (${placeholders})
                 ORDER BY paper_id, position ASC`,
            )
            .all(...ids) as unknown as RawAuthorRow[];

        const keywordRows = this.db
            .prepare(
                `SELECT paper_id, keyword
                 FROM paper_keywords
                 WHERE paper_id IN (${placeholders})`,
            )
            .all(...ids) as unknown as RawKeywordRow[];

        const artifactRows = this.db
            .prepare(
                `SELECT paper_id, format, storage_backend, file_path, sha256,
                        byte_size, page_count, needs_ocr, extracted_text_path,
                        markdown_path, downloaded_at, auth_mode_used
                 FROM artifacts
                 WHERE paper_id IN (${placeholders})
                 ORDER BY id ASC`,
            )
            .all(...ids) as unknown as RawArtifactRow[];

        const authorsByPaper = new Map<string, Author[]>();
        for (const a of authorRows) {
            const list = authorsByPaper.get(a.paper_id) ?? [];
            list.push({
                name: a.name,
                ...(a.orcid ? { orcid: a.orcid } : {}),
                ...(a.affiliation ? { affiliation: a.affiliation } : {}),
            });
            authorsByPaper.set(a.paper_id, list);
        }

        const keywordsByPaper = new Map<string, string[]>();
        for (const k of keywordRows) {
            const list = keywordsByPaper.get(k.paper_id) ?? [];
            list.push(k.keyword);
            keywordsByPaper.set(k.paper_id, list);
        }

        const artifactsByPaper = new Map<string, ArtifactRecord[]>();
        for (const art of artifactRows) {
            const list = artifactsByPaper.get(art.paper_id) ?? [];
            list.push({
                paperId: art.paper_id,
                format: art.format as 'pdf' | 'html',
                filePath: art.file_path,
                sha256: art.sha256,
                byteSize: Number(art.byte_size),
                ...(art.page_count !== null ? { pageCount: Number(art.page_count) } : {}),
                needsOcr: Boolean(art.needs_ocr),
                ...(art.extracted_text_path ? { extractedTextPath: art.extracted_text_path } : {}),
                ...(art.markdown_path ? { markdownPath: art.markdown_path } : {}),
                downloadedAt: art.downloaded_at,
                authModeUsed: art.auth_mode_used as ArtifactRecord['authModeUsed'],
            });
            artifactsByPaper.set(art.paper_id, list);
        }

        return rows.map((row) => {
            let referencedDois: string[] = [];
            try {
                const parsed = JSON.parse(row.referenced_dois);
                if (Array.isArray(parsed)) referencedDois = parsed;
            } catch {
                referencedDois = [];
            }

            const entry: CatalogEntry = {
                metadata: {
                    id: row.id,
                    ...(row.doi ? { doi: row.doi } : {}),
                    title: row.title,
                    authors: authorsByPaper.get(row.id) ?? [],
                    ...(row.year !== null ? { year: Number(row.year) } : {}),
                    ...(row.published_date ? { publishedDate: row.published_date } : {}),
                    ...(row.venue ? { venue: row.venue } : {}),
                    ...(row.volume ? { volume: row.volume } : {}),
                    ...(row.issue ? { issue: row.issue } : {}),
                    ...(row.pages ? { pages: row.pages } : {}),
                    ...(row.publisher ? { publisher: row.publisher } : {}),
                    ...(row.abstract ? { abstract: row.abstract } : {}),
                    keywords: keywordsByPaper.get(row.id) ?? [],
                    ...(row.discipline ? { discipline: row.discipline as Discipline } : {}),
                    canonicalUrl: row.canonical_url,
                    sourceDatabase: row.source_database,
                    ...(row.oa_pdf_url ? { oaPdfUrl: row.oa_pdf_url } : {}),
                    ...(row.pdf_url ? { pdfUrl: row.pdf_url } : {}),
                    ...(row.html_fulltext_url ? { htmlFullTextUrl: row.html_fulltext_url } : {}),
                    ...(row.citation_count !== null
                        ? { citationCount: Number(row.citation_count) }
                        : {}),
                    referencedDois,
                    ...(row.openalex_id ? { openalexId: row.openalex_id } : {}),
                    scrapedAt: row.scraped_at,
                },
                artifacts: artifactsByPaper.get(row.id) ?? [],
            };

            const snippets: DbSnippet[] = [];
            const matchedSet = new Set<string>();
            if (queryTokens.length > 0) {
                const titleNorm = normalizeFold(entry.metadata.title);
                const authorsNorm = normalizeFold(
                    entry.metadata.authors.map((a) => a.name).join(' '),
                );
                const kwNorm = normalizeFold(entry.metadata.keywords.join(' '));
                const pubNorm = normalizeFold(
                    `${entry.metadata.publisher ?? ''} ${entry.metadata.venue ?? ''}`,
                );
                const absNorm = normalizeFold(entry.metadata.abstract ?? '');

                if (queryTokens.some((t) => titleNorm.includes(t))) matchedSet.add('title');
                if (queryTokens.some((t) => authorsNorm.includes(t))) matchedSet.add('authors');
                if (queryTokens.some((t) => kwNorm.includes(t))) matchedSet.add('keywords');
                if (queryTokens.some((t) => pubNorm.includes(t))) matchedSet.add('publisher');
                if (queryTokens.some((t) => absNorm.includes(t))) matchedSet.add('abstract');
            }
            if (row.fulltext_snippet && row.fulltext_snippet.trim()) {
                snippets.push({ source: 'fulltext.txt', text: row.fulltext_snippet.trim() });
                matchedSet.add('fulltext.txt');
            }
            if (row.abstract_snippet && row.abstract_snippet.trim()) {
                snippets.push({ source: 'abstract', text: row.abstract_snippet.trim() });
                matchedSet.add('abstract');
            }
            if (row.rank_score !== undefined && matchedSet.size === 0) {
                matchedSet.add('title');
            }
            const matchedFields = Array.from(matchedSet);

            return {
                entry,
                isUserUploaded: Boolean(row.is_user_uploaded),
                ...(row.rank_score !== undefined ? { score: Math.abs(Number(row.rank_score)) } : {}),
                ...(matchedFields.length > 0 ? { matchedFields } : {}),
                ...(snippets.length > 0 ? { snippets } : {}),
            };
        });
    }
}
