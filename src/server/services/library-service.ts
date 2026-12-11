import { EventEmitter } from 'node:events';
import { existsSync, statSync, watch, type FSWatcher } from 'node:fs';
import { isAbsolute, join, resolve, sep } from 'node:path';
import type { AppConfig } from '../../config.js';
import { extractPdfTextFromFile } from '../../extractors/pdf-text.js';
import type { CatalogEntry, Discipline } from '../../schemas.js';
import { formatBibtex, formatCslJson } from '../../storage/exporters.js';
import { PaperRepository } from '../../storage/repository.js';
import {
    searchLocalLibrary,
    summarizeLibrarySubjects,
    type LocalSearchHit,
    type LocalSearchOptions,
    type SearchSnippet,
} from '../../storage/search.js';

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
    score?: number;
    matchedFields?: string[];
    matchedTerms?: string[];
    snippets?: SearchSnippet[];
}

export interface LibraryPaperDetailDTO extends LibraryPaperDTO {
    bibtex: string;
    cslJson: Record<string, unknown>;
}

export interface LibraryListParams {
    discipline?: string;
    publisher?: string;
    yearFrom?: number;
    yearTo?: number;
    format?: 'pdf' | 'html';
    downloadedOnly?: boolean;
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

export class LibraryService extends EventEmitter {
    public readonly repository: PaperRepository;
    private readonly config: AppConfig;
    private watcher: FSWatcher | null = null;
    private reloadTimer: NodeJS.Timeout | null = null;

    constructor(config: AppConfig, repository?: PaperRepository) {
        super();
        this.config = config;
        this.repository =
            repository ??
            new PaperRepository({
                dataDir: config.dataDir,
                papersDir: config.papersDir,
                catalogPath: config.catalogPath,
            });
    }

    /**
     * Watches `data/catalog.jsonl` (or `dataDir`) so CLI runs automatically sync into the web UI.
     */
    public startWatching(): void {
        if (this.watcher) return;
        try {
            this.watcher = watch(this.config.dataDir, (_eventType, filename) => {
                if (!filename || filename === 'catalog.jsonl') {
                    if (this.reloadTimer) clearTimeout(this.reloadTimer);
                    this.reloadTimer = setTimeout(() => {
                        this.repository.reloadCatalog();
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
    }

    public notifyUpdated(): void {
        this.emit('updated');
    }

    /**
     * Safely resolves an artifact file path strictly inside `dataDir` / `papersDir` (zero path traversal).
     */
    public resolveArtifactFile(
        paperId: string,
        kind: 'pdf' | 'html' | 'text' | 'markdown',
    ): { absPath: string; entry: CatalogEntry; sha256?: string } | null {
        const entry = this.repository.getEntry(paperId);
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

    private resolveRelativeSafe(filePath: string): string {
        return isAbsolute(filePath) ? filePath : resolve(this.config.dataDir, filePath);
    }

    public toPaperDTO(entry: CatalogEntry, hit?: LocalSearchHit): LibraryPaperDTO {
        const pdfArtifact = entry.artifacts.find((a) => a.format === 'pdf');
        const htmlArtifact = entry.artifacts.find((a) => a.format === 'html');

        const pdfFile = this.resolveArtifactFile(entry.metadata.id, 'pdf');
        const htmlFile = this.resolveArtifactFile(entry.metadata.id, 'html');
        const textFile = this.resolveArtifactFile(entry.metadata.id, 'text');
        const mdFile = this.resolveArtifactFile(entry.metadata.id, 'markdown');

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
        const hasText = Boolean(textFile);
        const hasMarkdown = Boolean(mdFile);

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
            score: hit?.score,
            matchedFields: hit?.matchedFields,
            matchedTerms: hit?.matchedTerms,
            snippets: hit?.snippets,
        };
    }

    public getLocalStatus(
        paperId: string,
    ): 'downloaded_pdf' | 'downloaded_html' | 'metadata_only' | 'not_downloaded' {
        const entry = this.repository.getEntry(paperId);
        if (!entry) return 'not_downloaded';
        return this.toPaperDTO(entry).localStatus;
    }

    public listPapers(params: LibraryListParams = {}): {
        items: LibraryPaperDTO[];
        total: number;
        page: number;
        pageSize: number;
    } {
        const downloadedOnly = params.downloadedOnly ?? true;
        const page = Math.max(1, params.page ?? 1);
        const pageSize = Math.min(Math.max(1, params.pageSize ?? 50), 200);
        const normDisc = params.discipline?.trim().toLowerCase();
        const normPub = params.publisher?.trim().toLowerCase();

        let items = this.repository.listEntries().map((e) => this.toPaperDTO(e));

        if (downloadedOnly) {
            items = items.filter((p) => p.localStatus !== 'metadata_only');
        }
        if (params.format === 'pdf') {
            items = items.filter((p) => p.availability.hasPdf);
        } else if (params.format === 'html') {
            items = items.filter((p) => p.availability.hasHtml || p.availability.hasMarkdown);
        }
        if (normDisc && normDisc !== 'all') {
            items = items.filter((p) => (p.metadata.discipline ?? 'unclassified').toLowerCase() === normDisc);
        }
        if (normPub) {
            items = items.filter((p) =>
                (p.metadata.publisher ?? '').toLowerCase().includes(normPub),
            );
        }
        if (params.yearFrom !== undefined) {
            items = items.filter(
                (p) => p.metadata.year !== undefined && p.metadata.year >= params.yearFrom!,
            );
        }
        if (params.yearTo !== undefined) {
            items = items.filter(
                (p) => p.metadata.year !== undefined && p.metadata.year <= params.yearTo!,
            );
        }

        const sort = params.sort ?? 'recent';
        items.sort((a, b) => {
            if (sort === 'year_desc') {
                return (b.metadata.year ?? 0) - (a.metadata.year ?? 0);
            }
            if (sort === 'year_asc') {
                return (a.metadata.year ?? 9999) - (b.metadata.year ?? 9999);
            }
            if (sort === 'citations_desc') {
                return (b.metadata.citationCount ?? 0) - (a.metadata.citationCount ?? 0);
            }
            if (sort === 'title_asc') {
                return a.metadata.title.localeCompare(b.metadata.title);
            }
            // default: recent downloadedAt or scrapedAt
            const aTime = a.availability.downloadedAt ?? a.metadata.scrapedAt;
            const bTime = b.availability.downloadedAt ?? b.metadata.scrapedAt;
            return bTime.localeCompare(aTime);
        });

        const total = items.length;
        const start = (page - 1) * pageSize;
        return {
            items: items.slice(start, start + pageSize),
            total,
            page,
            pageSize,
        };
    }

    public searchPapers(options: LocalSearchOptions): LibraryPaperDTO[] {
        const entries = this.repository.listEntries();
        const hits = searchLocalLibrary(entries, options, {
            dataDir: this.config.dataDir,
            papersDir: this.config.papersDir,
        });
        return hits.map((hit) => this.toPaperDTO(hit.entry, hit));
    }

    public getPaperDetail(paperId: string): LibraryPaperDetailDTO | null {
        const entry = this.repository.getEntry(paperId);
        if (!entry) return null;
        const base = this.toPaperDTO(entry);
        const bibtex = formatBibtex([entry]).trim();
        const cslArr = JSON.parse(formatCslJson([entry])) as Array<Record<string, unknown>>;
        return {
            ...base,
            bibtex,
            cslJson: cslArr[0] ?? {},
        };
    }

    public updatePaper(
        paperId: string,
        patch: { discipline?: Discipline; keywords?: string[]; title?: string },
    ): LibraryPaperDetailDTO | null {
        const updated = this.repository.patchMetadata(paperId, patch);
        if (!updated) return null;
        this.notifyUpdated();
        return this.getPaperDetail(paperId);
    }

    public async extractPaperText(paperId: string): Promise<LibraryPaperDetailDTO | null> {
        const pdf = this.resolveArtifactFile(paperId, 'pdf');
        if (!pdf) return null;

        const pdfArtifact = pdf.entry.artifacts.find((a) => a.format === 'pdf');
        const extracted = await extractPdfTextFromFile(pdf.absPath);
        const textPath =
            extracted.text.length > 0
                ? this.repository.saveExtractedPdfText(pdf.entry.metadata, extracted.text)
                : undefined;

        if (pdfArtifact) {
            this.repository.recordArtifact(paperId, {
                ...pdfArtifact,
                pageCount: extracted.pageCount,
                needsOcr: extracted.needsOcr,
                extractedTextPath: textPath,
            });
        }
        this.notifyUpdated();
        return this.getPaperDetail(paperId);
    }

    public deletePaper(paperId: string): boolean {
        const removed = this.repository.removePaper(paperId);
        if (removed) {
            this.notifyUpdated();
        }
        return removed;
    }

    public getSummary(downloadedOnly = true): LibrarySummaryDTO {
        const entries = this.repository.listEntries();
        const base = summarizeLibrarySubjects(
            entries,
            { dataDir: this.config.dataDir, papersDir: this.config.papersDir },
            downloadedOnly,
        );

        let downloadedPdfs = 0;
        let downloadedHtmlOnly = 0;
        let metadataOnly = 0;
        let totalStorageBytes = 0;
        const publisherCounts = new Map<string, number>();
        const yearCounts = new Map<number, number>();

        for (const entry of entries) {
            const dto = this.toPaperDTO(entry);
            if (dto.localStatus === 'downloaded_pdf') {
                downloadedPdfs += 1;
            } else if (dto.localStatus === 'downloaded_html') {
                downloadedHtmlOnly += 1;
            } else {
                metadataOnly += 1;
            }

            for (const artifact of entry.artifacts) {
                totalStorageBytes += artifact.byteSize;
            }

            if (downloadedOnly && dto.localStatus === 'metadata_only') continue;

            if (entry.metadata.publisher) {
                publisherCounts.set(
                    entry.metadata.publisher,
                    (publisherCounts.get(entry.metadata.publisher) ?? 0) + 1,
                );
            }
            if (entry.metadata.year) {
                yearCounts.set(entry.metadata.year, (yearCounts.get(entry.metadata.year) ?? 0) + 1);
            }
        }

        const publishers = Array.from(publisherCounts.entries())
            .map(([publisher, count]) => ({ publisher, count }))
            .sort((a, b) => b.count - a.count || a.publisher.localeCompare(b.publisher))
            .slice(0, 25);

        const years = Array.from(yearCounts.entries())
            .map(([year, count]) => ({ year, count }))
            .sort((a, b) => b.year - a.year);

        return {
            totalPapers: base.totalPapers,
            downloadedPapers: base.downloadedPapers,
            downloadedPdfs,
            downloadedHtmlOnly,
            metadataOnly,
            totalStorageBytes,
            disciplines: base.disciplines,
            publishers,
            years,
            topKeywords: base.topKeywords,
        };
    }

    public exportEntries(filter?: { ids?: string[]; discipline?: string; downloadedOnly?: boolean }): {
        bibtex: string;
        cslJson: string;
    } {
        let entries = this.repository.listEntries();
        if (filter?.ids && filter.ids.length > 0) {
            const idSet = new Set(filter.ids);
            entries = entries.filter((e) => idSet.has(e.metadata.id));
        }
        if (filter?.discipline) {
            const disc = filter.discipline.toLowerCase();
            entries = entries.filter((e) => (e.metadata.discipline ?? '').toLowerCase() === disc);
        }
        if (filter?.downloadedOnly) {
            entries = entries.filter((e) => this.toPaperDTO(e).localStatus !== 'metadata_only');
        }
        return {
            bibtex: formatBibtex(entries),
            cslJson: formatCslJson(entries),
        };
    }
}
