import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import {
    ArtifactRecordSchema,
    CatalogEntrySchema,
    PaperMetadataSchema,
    sanitizeSlug,
    type ArtifactRecord,
    type CatalogEntry,
    type PaperMetadata,
} from '../schemas.js';

export function computeSha256(data: Buffer | Uint8Array | string): string {
    return createHash('sha256').update(data).digest('hex');
}

/**
 * Writes a file atomically by writing to a temporary sibling file and renaming.
 */
export function writeFileAtomic(targetPath: string, data: Buffer | Uint8Array | string): void {
    mkdirSync(dirname(targetPath), { recursive: true });
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmpPath, data);
    renameSync(tmpPath, targetPath);
}

export class PaperRepository {
    private readonly dataDir: string;
    private readonly papersDir: string;
    private readonly catalogPath: string;
    private readonly index = new Map<string, CatalogEntry>();

    constructor(options: { dataDir: string; papersDir: string; catalogPath: string }) {
        this.dataDir = options.dataDir;
        this.papersDir = options.papersDir;
        this.catalogPath = options.catalogPath;
        mkdirSync(this.dataDir, { recursive: true });
        mkdirSync(this.papersDir, { recursive: true });
        this.loadCatalog();
    }

    private loadCatalog(): void {
        this.index.clear();
        if (!existsSync(this.catalogPath)) return;
        const lines = readFileSync(this.catalogPath, 'utf8').split(/\r?\n/);
        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            try {
                const parsed = CatalogEntrySchema.safeParse(JSON.parse(trimmed));
                if (parsed.success) {
                    this.index.set(parsed.data.metadata.id, parsed.data);
                }
            } catch {
                // Skip corrupted catalog line rather than crashing
            }
        }
    }

    /**
     * Reloads `catalog.jsonl` from disk into memory (used when external CLI commands update the catalog).
     */
    public reloadCatalog(): void {
        this.loadCatalog();
    }

    private flushCatalog(): void {
        const lines = Array.from(this.index.values()).map((entry) => JSON.stringify(entry));
        writeFileAtomic(this.catalogPath, lines.join('\n') + (lines.length > 0 ? '\n' : ''));
    }

    public getPaperDir(metadata: Pick<PaperMetadata, 'id' | 'year'>): string {
        const yearBucket = metadata.year ? String(metadata.year) : 'undated';
        const slug = sanitizeSlug(metadata.id);
        return join(this.papersDir, yearBucket, slug);
    }

    public hasPaper(paperId: string): boolean {
        return this.index.has(paperId);
    }

    public hasArtifact(paperId: string, format: 'pdf' | 'html'): boolean {
        const entry = this.index.get(paperId);
        if (!entry) return false;
        return entry.artifacts.some((a) => a.format === format);
    }

    public getEntry(paperId: string): CatalogEntry | undefined {
        return this.index.get(paperId);
    }

    public listEntries(): CatalogEntry[] {
        return Array.from(this.index.values());
    }

    /**
     * Merges and saves paper metadata both in `data/papers/<year>/<slug>/metadata.json`
     * and in the master `data/catalog.jsonl` index.
     */
    public upsertMetadata(metadataInput: PaperMetadata): CatalogEntry {
        const validated = PaperMetadataSchema.parse(metadataInput);
        const existing = this.index.get(validated.id);

        const mergedMetadata: PaperMetadata = existing
            ? PaperMetadataSchema.parse({
                  ...existing.metadata,
                  ...validated,
                  authors:
                      validated.authors.length > 0
                          ? validated.authors
                          : existing.metadata.authors,
                  keywords: Array.from(
                      new Set([...existing.metadata.keywords, ...validated.keywords]),
                  ),
                  referencedDois: Array.from(
                      new Set([...existing.metadata.referencedDois, ...validated.referencedDois]),
                  ),
                  abstract: validated.abstract ?? existing.metadata.abstract,
                  oaPdfUrl: validated.oaPdfUrl ?? existing.metadata.oaPdfUrl,
                  pdfUrl: validated.pdfUrl ?? existing.metadata.pdfUrl,
                  htmlFullTextUrl: validated.htmlFullTextUrl ?? existing.metadata.htmlFullTextUrl,
              })
            : validated;

        const entry: CatalogEntry = {
            metadata: mergedMetadata,
            artifacts: existing?.artifacts ?? [],
        };

        const paperDir = this.getPaperDir(mergedMetadata);
        writeFileAtomic(
            join(paperDir, 'metadata.json'),
            JSON.stringify(entry, null, 2) + '\n',
        );

        this.index.set(mergedMetadata.id, entry);
        this.flushCatalog();
        return entry;
    }

    /**
     * Replaces editable fields (such as discipline or keywords) for an existing catalog entry.
     */
    public patchMetadata(
        paperId: string,
        patch: Partial<Pick<PaperMetadata, 'discipline' | 'keywords' | 'title' | 'venue' | 'publisher'>>,
    ): CatalogEntry | null {
        const existing = this.index.get(paperId);
        if (!existing) return null;

        const updatedMeta = PaperMetadataSchema.parse({
            ...existing.metadata,
            ...patch,
        });

        const updated: CatalogEntry = {
            metadata: updatedMeta,
            artifacts: existing.artifacts,
        };

        const paperDir = this.getPaperDir(updatedMeta);
        writeFileAtomic(
            join(paperDir, 'metadata.json'),
            JSON.stringify(updated, null, 2) + '\n',
        );

        this.index.set(paperId, updated);
        this.flushCatalog();
        return updated;
    }

    /**
     * Removes a paper from the catalog and deletes its local paper directory.
     */
    public removePaper(paperId: string): boolean {
        const existing = this.index.get(paperId);
        if (!existing) return false;

        const paperDir = this.getPaperDir(existing.metadata);
        if (existsSync(paperDir)) {
            rmSync(paperDir, { recursive: true, force: true });
        }

        this.index.delete(paperId);
        this.flushCatalog();
        return true;
    }

    /**
     * Records a downloaded HTML or PDF artifact for a paper and refreshes metadata.json + catalog.jsonl.
     */
    public recordArtifact(paperId: string, artifactInput: ArtifactRecord): CatalogEntry {
        const existing = this.index.get(paperId);
        if (!existing) {
            throw new Error(`Cannot record artifact for unknown paperId "${paperId}"`);
        }

        const artifact = ArtifactRecordSchema.parse({
            ...artifactInput,
            filePath: artifactInput.filePath.startsWith(this.dataDir)
                ? relative(this.dataDir, artifactInput.filePath)
                : artifactInput.filePath,
        });

        const filtered = existing.artifacts.filter((a) => a.format !== artifact.format);
        filtered.push(artifact);

        const updated: CatalogEntry = {
            metadata: existing.metadata,
            artifacts: filtered,
        };

        const paperDir = this.getPaperDir(updated.metadata);
        writeFileAtomic(
            join(paperDir, 'metadata.json'),
            JSON.stringify(updated, null, 2) + '\n',
        );

        this.index.set(paperId, updated);
        this.flushCatalog();
        return updated;
    }

    public saveHtmlSnapshot(
        metadata: PaperMetadata,
        rawHtml: string,
        markdown?: string,
    ): { htmlPath: string; markdownPath?: string; sha256: string; byteSize: number } {
        const paperDir = this.getPaperDir(metadata);
        const htmlPath = join(paperDir, 'fulltext.html');
        const htmlBuf = Buffer.from(rawHtml, 'utf8');
        writeFileAtomic(htmlPath, htmlBuf);

        let markdownPath: string | undefined;
        if (markdown) {
            markdownPath = join(paperDir, 'fulltext.md');
            writeFileAtomic(markdownPath, markdown);
        }

        return {
            htmlPath,
            markdownPath,
            sha256: computeSha256(htmlBuf),
            byteSize: htmlBuf.byteLength,
        };
    }

    public saveExtractedPdfText(metadata: PaperMetadata, text: string): string {
        const paperDir = this.getPaperDir(metadata);
        const txtPath = join(paperDir, 'fulltext.txt');
        writeFileAtomic(txtPath, text);
        return txtPath;
    }
}
