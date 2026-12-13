import { z } from 'zod';
import {
    buildPaperId,
    normalizeDoi,
    PaperMetadataSchema,
    type Discipline,
    type PaperMetadata,
    type SearchQuery,
} from '../schemas.js';

const CrossrefAuthorSchema = z.object({
    given: z.string().optional(),
    family: z.string().optional(),
    name: z.string().optional(),
    ORCID: z.string().optional(),
    affiliation: z.array(z.object({ name: z.string().optional() })).optional(),
});

const CrossrefMessageSchema = z.object({
    DOI: z.string(),
    URL: z.string().url().optional(),
    resource: z
        .object({
            primary: z
                .object({
                    URL: z.string().optional(),
                })
                .optional(),
        })
        .optional(),
    title: z.array(z.string()).optional(),
    author: z.array(CrossrefAuthorSchema).optional(),
    'container-title': z.array(z.string()).optional(),
    publisher: z.string().optional(),
    volume: z.string().optional(),
    issue: z.string().optional(),
    page: z.string().optional(),
    abstract: z.string().optional(),
    subject: z.array(z.string()).optional(),
    issued: z
        .object({
            'date-parts': z.array(z.array(z.number().int().nullable())).optional(),
        })
        .optional(),
    'is-referenced-by-count': z.number().int().nonnegative().optional(),
    reference: z
        .array(z.object({ DOI: z.string().optional() }))
        .optional(),
    link: z
        .array(
            z.object({
                URL: z.string().optional(),
                'content-type': z.string().optional(),
            }),
        )
        .optional(),
});

const CrossrefResponseSchema = z.object({
    message: CrossrefMessageSchema,
});

const CrossrefSearchResponseSchema = z.object({
    message: z.object({
        items: z.array(CrossrefMessageSchema).default([]),
    }),
});

/**
 * Verified Crossref Member IDs corresponding to the built-in publisher presets.
 * Enables reliable fallback discovery via `https://api.crossref.org/works` when OpenAlex
 * rate-limits anonymous search queries.
 */
export const CROSSREF_PUBLISHER_MEMBERS: Record<string, string[]> = {
    cambridge: ['56'],
    oxford: ['286'],
    springer: ['297'],
    elsevier: ['78'],
    sciencedirect: ['78'],
    brill: ['50'],
    degruyter: ['374'],
    'brill-degruyter': ['50', '374'],
    muse: ['147'],
    jhup: ['147'],
    pdcnet: ['3884'],
    pdc: ['3884'],
    tandf: ['301'],
    taylor: ['301'],
    routledge: ['301'],
    wiley: ['311'],
    sage: ['179'],
    uchicago: ['200'],
    chicago: ['200'],
};

function stripJatsXml(raw: string | undefined): string | undefined {
    if (!raw) return undefined;
    const cleaned = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return cleaned.length > 0 ? cleaned : undefined;
}

function safeHttpUrl(raw: string | undefined): string | undefined {
    if (!raw) return undefined;
    try {
        const parsed = new URL(raw);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            return parsed.toString();
        }
        return undefined;
    } catch {
        return undefined;
    }
}

function mapCrossrefItemToMetadata(
    msg: z.infer<typeof CrossrefMessageSchema>,
    discipline?: Discipline,
): PaperMetadata | null {
    const doi = normalizeDoi(msg.DOI);
    if (!doi) return null;

    const title = msg.title?.[0]?.trim();
    if (!title) return null;

    const rawParts = msg.issued?.['date-parts']?.[0]?.filter(
        (n): n is number => typeof n === 'number' && Number.isInteger(n),
    );
    const year = rawParts?.[0];
    const publishedDate =
        rawParts && rawParts.length > 0
            ? rawParts.map((n, i) => (i === 0 ? String(n) : String(n).padStart(2, '0'))).join('-')
            : undefined;

    const authors = (msg.author ?? [])
        .map((a) => ({
            name: a.name?.trim() || [a.given, a.family].filter(Boolean).join(' ').trim(),
            orcid: a.ORCID,
            affiliation: a.affiliation?.[0]?.name,
        }))
        .filter((a) => a.name.length > 0);

    const pdfLink = safeHttpUrl(msg.link?.find((l) => l['content-type']?.includes('pdf'))?.URL);
    const canonicalUrl =
        safeHttpUrl(msg.resource?.primary?.URL) ??
        safeHttpUrl(msg.URL) ??
        `https://doi.org/${doi}`;
    const referencedDois = (msg.reference ?? [])
        .map((r) => normalizeDoi(r.DOI))
        .filter((d): d is string => Boolean(d));

    const metadata = PaperMetadataSchema.safeParse({
        id: buildPaperId(doi, canonicalUrl),
        doi,
        title,
        authors,
        year: year && year >= 1000 && year <= 2100 ? year : undefined,
        publishedDate,
        venue: msg['container-title']?.[0]?.trim(),
        volume: msg.volume,
        issue: msg.issue,
        pages: msg.page,
        publisher: msg.publisher,
        abstract: stripJatsXml(msg.abstract),
        keywords: (msg.subject ?? []).map((s) => s.trim()).filter(Boolean),
        discipline,
        canonicalUrl,
        sourceDatabase: 'crossref',
        pdfUrl: pdfLink,
        citationCount: msg['is-referenced-by-count'],
        referencedDois,
        scrapedAt: new Date().toISOString(),
    });

    return metadata.success ? metadata.data : null;
}

export interface CrossrefClientOptions {
    contactEmail?: string;
    fetchImpl?: typeof fetch;
}

/**
 * Resolves authoritative bibliographic metadata & publisher landing URL for a DOI via Crossref.
 */
export async function resolveDoiViaCrossref(
    rawDoi: string,
    options: CrossrefClientOptions = {},
): Promise<PaperMetadata | null> {
    const doi = normalizeDoi(rawDoi);
    if (!doi) return null;

    const fetchFn = options.fetchImpl ?? fetch;
    const url = new URL(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
    if (options.contactEmail) {
        url.searchParams.set('mailto', options.contactEmail);
    }

    const res = await fetchFn(url, {
        headers: {
            Accept: 'application/json',
            'User-Agent': `human-hub-research-paper/1.0 (mailto:${options.contactEmail ?? 'researcher@example.edu'})`,
        },
    });

    if (!res.ok) {
        return null;
    }

    const parsed = CrossrefResponseSchema.safeParse(await res.json());
    if (!parsed.success) {
        return null;
    }

    return mapCrossrefItemToMetadata(parsed.data.message);
}

/**
 * Searches Crossref Works API with publisher member filtering, author queries, year bounds,
 * and optional citation-count re-ranking. Supports keyword-less facet-only discovery.
 */
export async function searchCrossref(
    query: SearchQuery,
    options: CrossrefClientOptions = {},
): Promise<PaperMetadata[]> {
    const fetchFn = options.fetchImpl ?? fetch;
    const url = new URL('https://api.crossref.org/works');

    const targetDisciplines =
        query.disciplines && query.disciplines.length > 0
            ? query.disciplines
            : query.discipline !== 'humanities'
              ? [query.discipline]
              : [];

    const queryText = query.terms.join(' ').trim();
    const lowerQuery = queryText.toLowerCase();
    const missingDisciplineTerms = targetDisciplines.filter((d) => !lowerQuery.includes(d));
    const bibliographicQuery = [queryText, ...missingDisciplineTerms].join(' ').trim();

    if (bibliographicQuery) {
        url.searchParams.set('query.bibliographic', bibliographicQuery);
    }
    if (query.author && query.author.trim()) {
        url.searchParams.set('query.author', query.author.trim());
    }
    if (!queryText && (query.sort === 'citations' || !bibliographicQuery)) {
        url.searchParams.set('sort', 'is-referenced-by-count');
        url.searchParams.set('order', 'desc');
    }

    const desiredRows =
        query.sort === 'citations'
            ? Math.min(Math.max(query.maxResults * 3, 40), 100)
            : Math.min(Math.max(query.maxResults * 2, 20), 100);
    url.searchParams.set('rows', String(desiredRows));

    const filters: string[] = ['type:journal-article'];
    const memberIds = new Set<string>();
    const fallbackPatterns: string[] = [];

    for (const rawPub of query.publishers ?? []) {
        const key = rawPub.trim().toLowerCase();
        const mapped = CROSSREF_PUBLISHER_MEMBERS[key];
        if (mapped) {
            for (const id of mapped) memberIds.add(id);
        } else if (key) {
            fallbackPatterns.push(key);
        }
    }

    for (const id of memberIds) {
        filters.push(`member:${id}`);
    }
    if (query.yearFrom) {
        filters.push(`from-pub-date:${query.yearFrom}-01-01`);
    }
    if (query.yearTo) {
        filters.push(`until-pub-date:${query.yearTo}-12-31`);
    }
    url.searchParams.set('filter', filters.join(','));

    if (options.contactEmail) {
        url.searchParams.set('mailto', options.contactEmail);
    }

    const res = await fetchFn(url, {
        headers: {
            Accept: 'application/json',
            'User-Agent': `human-hub-research-paper/1.0 (mailto:${options.contactEmail ?? 'researcher@example.edu'})`,
        },
    });

    if (!res.ok) {
        throw new Error(`Crossref search failed (${res.status} ${res.statusText}): ${url.toString()}`);
    }

    const parsed = CrossrefSearchResponseSchema.parse(await res.json());
    const primaryDiscipline = targetDisciplines[0] ?? query.discipline;

    let papers = parsed.message.items
        .map((item) => mapCrossrefItemToMetadata(item, primaryDiscipline))
        .filter((p): p is PaperMetadata => p !== null);

    if (fallbackPatterns.length > 0 && memberIds.size === 0) {
        papers = papers.filter((p) => {
            const hay = `${p.publisher ?? ''} ${p.venue ?? ''}`.toLowerCase();
            return fallbackPatterns.some((pat) => hay.includes(pat));
        });
    }

    if (query.sort === 'citations' || !queryText) {
        papers.sort((a, b) => (b.citationCount ?? 0) - (a.citationCount ?? 0));
    }

    return papers.slice(0, query.maxResults);
}
