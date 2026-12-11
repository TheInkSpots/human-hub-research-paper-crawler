import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { sanitizeSlug, type CatalogEntry, type PaperMetadata } from '../schemas.js';

export interface LocalSearchOptions {
    /** Free-text keyword query; supports quoted phrases like `"practical wisdom" aristotle`. */
    query?: string;
    /** Explicit keywords/tags to match across metadata and (optionally) full text. */
    keywords?: string[];
    /** Subject/discipline filters (e.g. `philosophy`, `history`, `"business ethics"`). Matches ANY provided subject. */
    subjects?: string[];
    /** Author name substring filter. */
    author?: string;
    /** Minimum publication year (inclusive). */
    yearFrom?: number;
    /** Maximum publication year (inclusive). */
    yearTo?: number;
    /** Only search papers that have downloaded local PDF/HTML artifacts (default: true). */
    downloadedOnly?: boolean;
    /** Restrict to papers that have a specific downloaded artifact format. */
    format?: 'pdf' | 'html';
    /** Search inside locally extracted `fulltext.txt` and `fulltext.md` files (default: true). */
    includeFullText?: boolean;
    /** When true, matches if ANY query/keyword term matches (default: false = ALL terms must match). */
    matchAny?: boolean;
    /** Maximum number of results to return (default: 20). */
    limit?: number;
}

export interface SearchSnippet {
    source: 'abstract' | 'fulltext.txt' | 'fulltext.md';
    text: string;
}

export interface LocalPaperFiles {
    pdf?: string;
    html?: string;
    markdown?: string;
    text?: string;
}

export interface LocalSearchHit {
    entry: CatalogEntry;
    score: number;
    matchedTerms: string[];
    matchedSubjects: string[];
    matchedFields: string[];
    snippets: SearchSnippet[];
    files: LocalPaperFiles;
}

export interface LibrarySubjectSummary {
    totalPapers: number;
    downloadedPapers: number;
    disciplines: Record<string, number>;
    topKeywords: Array<{ keyword: string; count: number }>;
}

/**
 * Lowercases and strips diacritics (e.g., `Phronēsis` -> `phronesis`, `Göbekli` -> `gobekli`)
 * for humanities-friendly accent-insensitive matching.
 */
export function normalizeSearchText(input: string): string {
    return input
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
}

/**
 * Parses a search query into normalized tokens while preserving double-quoted phrases.
 * Example: `"Late Bronze Age" mediterranean` -> `['late bronze age', 'mediterranean']`
 */
export function tokenizeQuery(query: string): string[] {
    const tokens: string[] = [];
    const regex = /"([^"]+)"|([^\s,]+)/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(query)) !== null) {
        const raw = (match[1] ?? match[2] ?? '').trim();
        const norm = normalizeSearchText(raw);
        if (norm.length > 0 && !tokens.includes(norm)) {
            tokens.push(norm);
        }
    }
    return tokens;
}

function getPaperDir(papersDir: string, metadata: Pick<PaperMetadata, 'id' | 'year'>): string {
    const yearBucket = metadata.year ? String(metadata.year) : 'undated';
    return join(papersDir, yearBucket, sanitizeSlug(metadata.id));
}

function resolveMaybeRelative(baseDir: string, candidate?: string): string | undefined {
    if (!candidate) return undefined;
    const full = isAbsolute(candidate) ? candidate : resolve(baseDir, candidate);
    return existsSync(full) ? full : undefined;
}

function resolveLocalPaperFiles(
    entry: CatalogEntry,
    paths: { dataDir: string; papersDir: string },
): LocalPaperFiles {
    const paperDir = getPaperDir(paths.papersDir, entry.metadata);
    const pdfArtifact = entry.artifacts.find((a) => a.format === 'pdf');
    const htmlArtifact = entry.artifacts.find((a) => a.format === 'html');

    const pdf =
        resolveMaybeRelative(paths.dataDir, pdfArtifact?.filePath) ??
        resolveMaybeRelative(paperDir, 'paper.pdf');
    const html =
        resolveMaybeRelative(paths.dataDir, htmlArtifact?.filePath) ??
        resolveMaybeRelative(paperDir, 'fulltext.html');
    const text =
        resolveMaybeRelative(paths.dataDir, pdfArtifact?.extractedTextPath) ??
        resolveMaybeRelative(paperDir, 'fulltext.txt');
    const markdown =
        resolveMaybeRelative(paths.dataDir, htmlArtifact?.markdownPath) ??
        resolveMaybeRelative(paperDir, 'fulltext.md');

    return { pdf, html, markdown, text };
}

function countOccurrences(haystack: string, needle: string, maxCount = 10): number {
    if (!needle) return 0;
    let count = 0;
    let pos = 0;
    while (count < maxCount) {
        const idx = haystack.indexOf(needle, pos);
        if (idx === -1) break;
        count += 1;
        pos = idx + needle.length;
    }
    return count;
}

/**
 * Extracts a readable excerpt around the first occurrence of any matched term.
 */
export function extractSnippet(
    rawText: string,
    normalizedTerms: string[],
    radius = 110,
): string | undefined {
    if (!rawText || normalizedTerms.length === 0) return undefined;
    const compact = rawText.replace(/\s+/g, ' ').trim();
    const normCompact = normalizeSearchText(compact);

    let bestIndex = -1;
    let bestTermLen = 0;
    for (const term of normalizedTerms) {
        const idx = normCompact.indexOf(term);
        if (idx !== -1 && (bestIndex === -1 || idx < bestIndex)) {
            bestIndex = idx;
            bestTermLen = term.length;
        }
    }

    if (bestIndex === -1) return undefined;

    // Map normalized index safely onto compact string boundaries
    const start = Math.max(0, bestIndex - radius);
    const end = Math.min(compact.length, bestIndex + bestTermLen + radius);
    const prefix = start > 0 ? '...' : '';
    const suffix = end < compact.length ? '...' : '';
    return `${prefix}${compact.slice(start, end).trim()}${suffix}`;
}

function hasDownloadedArtifact(entry: CatalogEntry, files: LocalPaperFiles): boolean {
    return (
        entry.artifacts.length > 0 ||
        Boolean(files.pdf || files.html || files.text || files.markdown)
    );
}

/**
 * Searches locally downloaded papers (and optionally metadata-only catalog entries)
 * by keywords, subjects/disciplines, author, year range, and full-text content.
 */
export function searchLocalLibrary(
    entries: CatalogEntry[],
    options: LocalSearchOptions,
    paths: { dataDir: string; papersDir: string },
): LocalSearchHit[] {
    const downloadedOnly = options.downloadedOnly ?? true;
    const includeFullText = options.includeFullText ?? true;
    const matchAny = options.matchAny ?? false;
    const limit = Math.max(1, options.limit ?? 20);

    const queryTerms = options.query ? tokenizeQuery(options.query) : [];
    const keywordTerms = (options.keywords ?? [])
        .flatMap((k) => tokenizeQuery(k))
        .filter((t) => t.length > 0);
    const allTerms = Array.from(new Set([...queryTerms, ...keywordTerms]));

    const normalizedSubjects = (options.subjects ?? [])
        .map((s) => normalizeSearchText(s.trim()))
        .filter(Boolean);
    const normalizedAuthor = options.author ? normalizeSearchText(options.author.trim()) : undefined;

    const hits: LocalSearchHit[] = [];

    for (const entry of entries) {
        const { metadata } = entry;
        const files = resolveLocalPaperFiles(entry, paths);

        if (downloadedOnly && !hasDownloadedArtifact(entry, files)) {
            continue;
        }

        if (options.format === 'pdf' && !files.pdf && !entry.artifacts.some((a) => a.format === 'pdf')) {
            continue;
        }
        if (options.format === 'html' && !files.html && !entry.artifacts.some((a) => a.format === 'html')) {
            continue;
        }

        if (options.yearFrom !== undefined && (metadata.year === undefined || metadata.year < options.yearFrom)) {
            continue;
        }
        if (options.yearTo !== undefined && (metadata.year === undefined || metadata.year > options.yearTo)) {
            continue;
        }

        const normAuthors = normalizeSearchText(metadata.authors.map((a) => a.name).join(' '));
        if (normalizedAuthor && !normAuthors.includes(normalizedAuthor)) {
            continue;
        }

        const normTitle = normalizeSearchText(metadata.title);
        const normAbstract = normalizeSearchText(metadata.abstract ?? '');
        const normKeywords = normalizeSearchText(metadata.keywords.join(' | '));
        const normVenue = normalizeSearchText(metadata.venue ?? '');
        const normDiscipline = normalizeSearchText(metadata.discipline ?? '');

        // Subject filter: matches discipline, keywords, venue, title, or abstract
        const matchedSubjects: string[] = [];
        if (normalizedSubjects.length > 0) {
            const subjectCorpus = `${normDiscipline} ${normKeywords} ${normVenue} ${normTitle} ${normAbstract}`;
            for (const subject of normalizedSubjects) {
                if (normDiscipline === subject || subjectCorpus.includes(subject)) {
                    matchedSubjects.push(subject);
                }
            }
            if (matchedSubjects.length === 0) {
                continue;
            }
        }

        // Load full-text files lazily only after metadata/subject/year filters pass
        let rawPdfText = '';
        let rawMarkdown = '';
        if (includeFullText && allTerms.length > 0) {
            if (files.text) {
                try {
                    rawPdfText = readFileSync(files.text, 'utf8');
                } catch {
                    // Ignore unreadable file
                }
            }
            if (files.markdown) {
                try {
                    rawMarkdown = readFileSync(files.markdown, 'utf8');
                } catch {
                    // Ignore unreadable file
                }
            }
        }

        const normPdfText = rawPdfText ? normalizeSearchText(rawPdfText) : '';
        const normMarkdown = rawMarkdown ? normalizeSearchText(rawMarkdown) : '';

        let score = 0;
        const matchedTerms: string[] = [];
        const matchedFieldsSet = new Set<string>();

        if (matchedSubjects.length > 0) {
            for (const subject of matchedSubjects) {
                if (normDiscipline === subject) {
                    score += 12;
                    matchedFieldsSet.add('discipline');
                } else if (normKeywords.includes(subject)) {
                    score += 8;
                    matchedFieldsSet.add('keywords');
                } else {
                    score += 4;
                    matchedFieldsSet.add('subject');
                }
            }
        }

        if (allTerms.length > 0) {
            for (const term of allTerms) {
                let termMatched = false;

                if (normTitle.includes(term)) {
                    score += 10;
                    matchedFieldsSet.add('title');
                    termMatched = true;
                }
                if (normKeywords.includes(term)) {
                    score += 8;
                    matchedFieldsSet.add('keywords');
                    termMatched = true;
                }
                if (normAbstract.includes(term)) {
                    score += 5;
                    matchedFieldsSet.add('abstract');
                    termMatched = true;
                }
                if (normVenue.includes(term) || normAuthors.includes(term)) {
                    score += 4;
                    matchedFieldsSet.add('venue/author');
                    termMatched = true;
                }
                if (normPdfText) {
                    const count = countOccurrences(normPdfText, term, 10);
                    if (count > 0) {
                        score += 2 + Math.min(count, 5) * 0.5;
                        matchedFieldsSet.add('fulltext.txt');
                        termMatched = true;
                    }
                }
                if (normMarkdown) {
                    const count = countOccurrences(normMarkdown, term, 10);
                    if (count > 0) {
                        score += 2 + Math.min(count, 5) * 0.5;
                        matchedFieldsSet.add('fulltext.md');
                        termMatched = true;
                    }
                }

                if (termMatched) {
                    matchedTerms.push(term);
                }
            }

            if (matchAny) {
                if (matchedTerms.length === 0) continue;
            } else {
                if (matchedTerms.length < allTerms.length) continue;
            }
        } else {
            // Browsing mode (no keyword query): prioritize downloaded PDFs & recent years
            if (files.pdf) score += 2;
            if (files.markdown) score += 1;
        }

        // Build readable snippets showing where terms appeared
        const snippets: SearchSnippet[] = [];
        const snippetTerms = matchedTerms.length > 0 ? matchedTerms : matchedSubjects;
        if (snippetTerms.length > 0) {
            if (metadata.abstract) {
                const absSnippet = extractSnippet(metadata.abstract, snippetTerms);
                if (absSnippet) snippets.push({ source: 'abstract', text: absSnippet });
            }
            if (rawPdfText && snippets.length < 2) {
                const txtSnippet = extractSnippet(rawPdfText, snippetTerms);
                if (txtSnippet) snippets.push({ source: 'fulltext.txt', text: txtSnippet });
            }
            if (rawMarkdown && snippets.length < 2) {
                const mdSnippet = extractSnippet(rawMarkdown, snippetTerms);
                if (mdSnippet) snippets.push({ source: 'fulltext.md', text: mdSnippet });
            }
        }

        hits.push({
            entry,
            score: Math.round(score * 10) / 10,
            matchedTerms,
            matchedSubjects,
            matchedFields: Array.from(matchedFieldsSet),
            snippets,
            files,
        });
    }

    hits.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const yearDiff = (b.entry.metadata.year ?? 0) - (a.entry.metadata.year ?? 0);
        if (yearDiff !== 0) return yearDiff;
        return a.entry.metadata.title.localeCompare(b.entry.metadata.title);
    });

    return hits.slice(0, limit);
}

/**
 * Summarizes available disciplines and top subject keywords across the local library.
 */
export function summarizeLibrarySubjects(
    entries: CatalogEntry[],
    paths: { dataDir: string; papersDir: string },
    downloadedOnly = true,
): LibrarySubjectSummary {
    const disciplines: Record<string, number> = {};
    const keywordCounts = new Map<string, { label: string; count: number }>();
    let downloadedPapers = 0;

    for (const entry of entries) {
        const files = resolveLocalPaperFiles(entry, paths);
        const isDownloaded = hasDownloadedArtifact(entry, files);
        if (isDownloaded) downloadedPapers += 1;
        if (downloadedOnly && !isDownloaded) continue;

        const disc = entry.metadata.discipline ?? 'unclassified';
        disciplines[disc] = (disciplines[disc] ?? 0) + 1;

        const seenForPaper = new Set<string>();
        for (const kw of entry.metadata.keywords) {
            const norm = normalizeSearchText(kw);
            if (!norm || seenForPaper.has(norm)) continue;
            seenForPaper.add(norm);
            const existing = keywordCounts.get(norm);
            if (existing) {
                existing.count += 1;
            } else {
                keywordCounts.set(norm, { label: kw, count: 1 });
            }
        }
    }

    const topKeywords = Array.from(keywordCounts.values())
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
        .slice(0, 30)
        .map(({ label, count }) => ({ keyword: label, count }));

    return {
        totalPapers: entries.length,
        downloadedPapers,
        disciplines,
        topKeywords,
    };
}
