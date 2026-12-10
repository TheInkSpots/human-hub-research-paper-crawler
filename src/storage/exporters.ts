import { join } from 'node:path';
import type { CatalogEntry, PaperMetadata } from '../schemas.js';
import { writeFileAtomic } from './repository.js';

function sanitizeBibtexValue(value: string): string {
    return value.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}

function buildCitationKey(meta: PaperMetadata, usedKeys: Set<string>): string {
    const firstAuthor = meta.authors[0]?.name ?? 'anon';
    const family =
        firstAuthor
            .trim()
            .split(/\s+/)
            .pop()
            ?.toLowerCase()
            .replace(/[^a-z0-9]/g, '') || 'anon';
    const year = meta.year ? String(meta.year) : 'nd';
    const firstTitleWord =
        meta.title
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, ' ')
            .split(/\s+/)
            .find((w) => w.length > 3 && !['from', 'with', 'into', 'that', 'this'].includes(w)) ??
        'paper';

    const baseKey = `${family}${year}${firstTitleWord}`;
    let key = baseKey;
    let suffix = 2;
    while (usedKeys.has(key)) {
        key = `${baseKey}_${suffix}`;
        suffix += 1;
    }
    usedKeys.add(key);
    return key;
}

/**
 * Formats catalog entries as BibTeX (.bib) suitable for Zotero, EndNote, or LaTeX.
 */
export function formatBibtex(entries: CatalogEntry[]): string {
    const usedKeys = new Set<string>();
    const blocks: string[] = [];

    for (const { metadata: m } of entries) {
        const key = buildCitationKey(m, usedKeys);
        const fields: Array<[string, string | undefined]> = [
            ['title', `{${sanitizeBibtexValue(m.title)}}`],
            [
                'author',
                m.authors.length > 0
                    ? m.authors.map((a) => sanitizeBibtexValue(a.name)).join(' and ')
                    : undefined,
            ],
            ['journal', m.venue ? sanitizeBibtexValue(m.venue) : undefined],
            ['year', m.year ? String(m.year) : undefined],
            ['volume', m.volume],
            ['number', m.issue],
            ['pages', m.pages],
            ['publisher', m.publisher ? sanitizeBibtexValue(m.publisher) : undefined],
            ['doi', m.doi],
            ['url', m.canonicalUrl],
            ['abstract', m.abstract ? sanitizeBibtexValue(m.abstract) : undefined],
            ['keywords', m.keywords.length > 0 ? m.keywords.join(', ') : undefined],
        ];

        const renderedFields = fields
            .filter((pair): pair is [string, string] => Boolean(pair[1]))
            .map(([k, v]) => `  ${k} = {${v}}`)
            .join(',\n');

        blocks.push(`@article{${key},\n${renderedFields}\n}`);
    }

    return blocks.join('\n\n') + (blocks.length > 0 ? '\n' : '');
}

function splitAuthorName(fullName: string): { family: string; given?: string } {
    const trimmed = fullName.trim();
    if (trimmed.includes(',')) {
        const [family, given] = trimmed.split(',', 2).map((s) => s.trim());
        return { family: family || trimmed, given: given || undefined };
    }
    const parts = trimmed.split(/\s+/);
    if (parts.length === 1) {
        return { family: parts[0] };
    }
    return {
        given: parts.slice(0, -1).join(' '),
        family: parts[parts.length - 1],
    };
}

/**
 * Formats catalog entries as CSL-JSON (native import format for Zotero / Chicago styles).
 */
export function formatCslJson(entries: CatalogEntry[]): string {
    const cslItems = entries.map(({ metadata: m }) => {
        const item: Record<string, unknown> = {
            id: m.id,
            type: 'article-journal',
            title: m.title,
            URL: m.canonicalUrl,
        };

        if (m.authors.length > 0) {
            item.author = m.authors.map((a) => splitAuthorName(a.name));
        }
        if (m.doi) item.DOI = m.doi;
        if (m.venue) item['container-title'] = m.venue;
        if (m.publisher) item.publisher = m.publisher;
        if (m.volume) item.volume = m.volume;
        if (m.issue) item.issue = m.issue;
        if (m.pages) item.page = m.pages;
        if (m.abstract) item.abstract = m.abstract;
        if (m.year) {
            item.issued = { 'date-parts': [[m.year]] };
        }
        return item;
    });

    return JSON.stringify(cslItems, null, 2) + '\n';
}

export function exportCatalogToFiles(
    entries: CatalogEntry[],
    exportsDir: string,
): { bibtexPath: string; cslJsonPath: string } {
    const bibtexPath = join(exportsDir, 'library.bib');
    const cslJsonPath = join(exportsDir, 'library.csl.json');

    writeFileAtomic(bibtexPath, formatBibtex(entries));
    writeFileAtomic(cslJsonPath, formatCslJson(entries));

    return { bibtexPath, cslJsonPath };
}
