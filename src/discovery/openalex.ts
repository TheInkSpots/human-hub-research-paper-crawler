import { z } from 'zod';
import {
    buildPaperId,
    normalizeDoi,
    PaperMetadataSchema,
    type Discipline,
    type PaperMetadata,
    type SearchQuery,
} from '../schemas.js';
import { searchCrossref } from './crossref.js';

export interface PublisherPreset {
    label: string;
    openalexIds: string[];
    matchPatterns: string[];
}

/**
 * Verified OpenAlex Publisher IDs for major humanities, social science, and academic publishers.
 * Used for server-side filtering via `primary_location.source.publisher_lineage:...`.
 */
export const PUBLISHER_PRESETS: Record<string, PublisherPreset> = {
    cambridge: {
        label: 'Cambridge University Press',
        openalexIds: ['P4310311721'],
        matchPatterns: ['cambridge'],
    },
    oxford: {
        label: 'Oxford University Press',
        openalexIds: ['P4310311648'],
        matchPatterns: ['oxford', 'oup.com'],
    },
    springer: {
        label: 'Springer / Springer Nature',
        openalexIds: ['P4310319900', 'P4310319965'],
        matchPatterns: ['springer'],
    },
    elsevier: {
        label: 'Elsevier (ScienceDirect)',
        openalexIds: ['P4310320990'],
        matchPatterns: ['elsevier', 'sciencedirect'],
    },
    sciencedirect: {
        label: 'Elsevier (ScienceDirect)',
        openalexIds: ['P4310320990'],
        matchPatterns: ['elsevier', 'sciencedirect'],
    },
    brill: {
        label: 'Brill',
        openalexIds: ['P4310320561'],
        matchPatterns: ['brill'],
    },
    degruyter: {
        label: 'De Gruyter',
        openalexIds: ['P4310313990', 'P4310320322'],
        matchPatterns: ['degruyter', 'de gruyter'],
    },
    'brill-degruyter': {
        label: 'Brill & De Gruyter',
        openalexIds: ['P4310320561', 'P4310313990'],
        matchPatterns: ['brill', 'degruyter', 'de gruyter'],
    },
    muse: {
        label: 'Project MUSE / Johns Hopkins University Press',
        openalexIds: ['P4310315678', 'P4320800630'],
        matchPatterns: ['johns hopkins', 'muse.jhu.edu', 'project muse'],
    },
    jhup: {
        label: 'Johns Hopkins University Press',
        openalexIds: ['P4310315678', 'P4320800630'],
        matchPatterns: ['johns hopkins', 'muse.jhu.edu'],
    },
    pdcnet: {
        label: 'Philosophy Documentation Center',
        openalexIds: ['P4310315703'],
        matchPatterns: ['philosophy documentation', 'pdcnet'],
    },
    pdc: {
        label: 'Philosophy Documentation Center',
        openalexIds: ['P4310315703'],
        matchPatterns: ['philosophy documentation', 'pdcnet'],
    },
    tandf: {
        label: 'Taylor & Francis',
        openalexIds: ['P4310320547'],
        matchPatterns: ['taylor', 'tandfonline', 'routledge'],
    },
    taylor: {
        label: 'Taylor & Francis',
        openalexIds: ['P4310320547'],
        matchPatterns: ['taylor', 'tandfonline', 'routledge'],
    },
    routledge: {
        label: 'Taylor & Francis / Routledge',
        openalexIds: ['P4310320547'],
        matchPatterns: ['taylor', 'tandfonline', 'routledge'],
    },
    wiley: {
        label: 'Wiley',
        openalexIds: ['P4310320595'],
        matchPatterns: ['wiley'],
    },
    sage: {
        label: 'SAGE Publishing',
        openalexIds: ['P4310320017'],
        matchPatterns: ['sage'],
    },
    uchicago: {
        label: 'University of Chicago Press',
        openalexIds: ['P4310315672'],
        matchPatterns: ['university of chicago', 'uchicago'],
    },
    chicago: {
        label: 'University of Chicago Press',
        openalexIds: ['P4310315672'],
        matchPatterns: ['university of chicago', 'uchicago'],
    },
};

/**
 * Verified OpenAlex Concept IDs for academic disciplines.
 */
export const DISCIPLINE_CONCEPT_IDS: Record<Discipline, string[]> = {
    archaeology: ['C166957645'],
    history: ['C95457728'],
    philosophy: ['C138885662'],
    humanities: ['C95457728', 'C138885662', 'C166957645'],
};

const OpenAlexAuthorSchema = z.object({
    author: z
        .object({
            display_name: z.string().nullable().optional(),
            orcid: z.string().nullable().optional(),
        })
        .optional(),
    institutions: z
        .array(
            z.object({
                display_name: z.string().nullable().optional(),
            }),
        )
        .optional(),
});

const OpenAlexLocationSchema = z.object({
    landing_page_url: z.string().nullable().optional(),
    pdf_url: z.string().nullable().optional(),
    is_oa: z.boolean().nullable().optional(),
    source: z
        .object({
            display_name: z.string().nullable().optional(),
            host_organization_name: z.string().nullable().optional(),
        })
        .nullable()
        .optional(),
});

const OpenAlexWorkSchema = z.object({
    id: z.string(),
    doi: z.string().nullable().optional(),
    title: z.string().nullable().optional(),
    display_name: z.string().nullable().optional(),
    publication_year: z.number().int().nullable().optional(),
    publication_date: z.string().nullable().optional(),
    cited_by_count: z.number().int().nonnegative().nullable().optional(),
    authorships: z.array(OpenAlexAuthorSchema).optional(),
    primary_location: OpenAlexLocationSchema.nullable().optional(),
    best_oa_location: OpenAlexLocationSchema.nullable().optional(),
    biblio: z
        .object({
            volume: z.string().nullable().optional(),
            issue: z.string().nullable().optional(),
            first_page: z.string().nullable().optional(),
            last_page: z.string().nullable().optional(),
        })
        .nullable()
        .optional(),
    keywords: z
        .array(
            z.object({
                display_name: z.string().nullable().optional(),
            }),
        )
        .optional(),
    abstract_inverted_index: z.record(z.string(), z.array(z.number().int())).nullable().optional(),
    referenced_works: z.array(z.string()).optional(),
});

const OpenAlexResponseSchema = z.object({
    meta: z
        .object({
            count: z.number().int().nonnegative(),
            per_page: z.number().int().positive(),
            page: z.number().int().positive(),
        })
        .optional(),
    results: z.array(OpenAlexWorkSchema),
});

type OpenAlexWork = z.infer<typeof OpenAlexWorkSchema>;

/**
 * Reconstructs plain-text abstract from OpenAlex's inverted index representation.
 */
export function reconstructAbstract(
    invertedIndex: Record<string, number[]> | null | undefined,
): string | undefined {
    if (!invertedIndex) return undefined;
    const words: string[] = [];
    for (const [token, positions] of Object.entries(invertedIndex)) {
        for (const pos of positions) {
            words[pos] = token;
        }
    }
    const text = words.filter(Boolean).join(' ').trim();
    return text.length > 0 ? text : undefined;
}

function safeUrl(value: string | null | undefined): string | undefined {
    if (!value) return undefined;
    try {
        return new URL(value).toString();
    } catch {
        return undefined;
    }
}

export function mapOpenAlexWorkToMetadata(
    work: OpenAlexWork,
    discipline?: Discipline,
): PaperMetadata | null {
    const title = (work.title ?? work.display_name ?? '').trim();
    if (!title) return null;

    const doi = normalizeDoi(work.doi);
    const landingUrl =
        safeUrl(work.primary_location?.landing_page_url) ??
        safeUrl(work.best_oa_location?.landing_page_url) ??
        (doi ? `https://doi.org/${doi}` : safeUrl(work.id));

    if (!landingUrl) return null;

    const oaPdfUrl =
        safeUrl(work.best_oa_location?.pdf_url) ??
        safeUrl(work.primary_location?.pdf_url);

    const authors = (work.authorships ?? [])
        .map((a) => ({
            name: a.author?.display_name?.trim() ?? '',
            orcid: a.author?.orcid ?? undefined,
            affiliation: a.institutions?.[0]?.display_name ?? undefined,
        }))
        .filter((a) => a.name.length > 0);

    const firstPage = work.biblio?.first_page?.trim();
    const lastPage = work.biblio?.last_page?.trim();
    const pages =
        firstPage && lastPage ? `${firstPage}-${lastPage}` : firstPage || undefined;

    const keywords = (work.keywords ?? [])
        .map((k) => k.display_name?.trim() ?? '')
        .filter(Boolean);

    const parsed = PaperMetadataSchema.safeParse({
        id: buildPaperId(doi, landingUrl),
        doi,
        title,
        authors,
        year: work.publication_year ?? undefined,
        publishedDate: work.publication_date ?? undefined,
        venue: work.primary_location?.source?.display_name ?? undefined,
        volume: work.biblio?.volume ?? undefined,
        issue: work.biblio?.issue ?? undefined,
        pages,
        publisher: work.primary_location?.source?.host_organization_name ?? undefined,
        abstract: reconstructAbstract(work.abstract_inverted_index),
        keywords,
        discipline,
        canonicalUrl: landingUrl,
        sourceDatabase: 'openalex',
        oaPdfUrl,
        pdfUrl: oaPdfUrl,
        citationCount: work.cited_by_count ?? undefined,
        referencedDois: [],
        openalexId: work.id,
        scrapedAt: new Date().toISOString(),
    });

    return parsed.success ? parsed.data : null;
}

export interface OpenAlexClientOptions {
    contactEmail?: string;
    apiKey?: string;
    fetchImpl?: typeof fetch;
    retryDelayMs?: number;
    /** Automatically fall back to Crossref Works API if OpenAlex returns HTTP 429/503 (default: true). */
    fallbackToCrossref?: boolean;
    onNotice?: (message: string) => void;
}

export interface ResolvedPublishers {
    openalexIds: string[];
    fallbackPatterns: string[];
}

function delay(ms: number): Promise<void> {
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchOpenAlexWithRetry(
    url: URL,
    options: OpenAlexClientOptions,
    maxRetries = 2,
): Promise<Response> {
    const fetchFn = options.fetchImpl ?? fetch;
    const baseDelay = options.retryDelayMs ?? 1_000;
    const headers = {
        Accept: 'application/json',
        'User-Agent': `human-hub-research-paper/1.0 (mailto:${options.contactEmail ?? 'researcher@example.edu'})`,
    };

    let res = await fetchFn(url, { headers });
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        if (res.status !== 502 && res.status !== 503 && res.status !== 504) {
            return res;
        }
        await delay(baseDelay * attempt);
        res = await fetchFn(url, { headers });
    }
    return res;
}

const authorIdCache = new Map<string, { ids: string[]; expiresAt: number }>();

/**
 * Resolves an author name into top matching OpenAlex Author IDs (`A...`) with 1h caching.
 */
export async function resolveOpenAlexAuthorIds(
    authorName: string,
    options: OpenAlexClientOptions = {},
): Promise<string[]> {
    const cleaned = authorName.trim();
    if (!cleaned) return [];
    const cacheKey = cleaned.toLowerCase();
    const cached = authorIdCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() && !options.fetchImpl) {
        return cached.ids;
    }

    const fetchFn = options.fetchImpl ?? fetch;
    try {
        const url = new URL('https://api.openalex.org/authors');
        url.searchParams.set('search', cleaned);
        url.searchParams.set('per-page', '3');
        url.searchParams.set('select', 'id,display_name');
        if (options.contactEmail) url.searchParams.set('mailto', options.contactEmail);
        if (options.apiKey) url.searchParams.set('api_key', options.apiKey);

        const res = await fetchFn(url, {
            headers: {
                Accept: 'application/json',
                'User-Agent': `human-hub-research-paper/1.0 (mailto:${options.contactEmail ?? 'researcher@example.edu'})`,
            },
        });
        if (!res.ok) return [];
        const json = (await res.json()) as { results?: Array<{ id?: string }> };
        const ids = (json.results ?? [])
            .map((r) => r.id?.split('/').pop()?.toUpperCase() ?? '')
            .filter((id) => /^A\d+$/.test(id));
        if (!options.fetchImpl) {
            authorIdCache.set(cacheKey, { ids, expiresAt: Date.now() + 60 * 60_000 });
        }
        return ids;
    } catch {
        return [];
    }
}

/**
 * Resolves publisher names, aliases (e.g. `cambridge`, `springer`, `brill`), or OpenAlex IDs (`P...`)
 * into OpenAlex publisher IDs for server-side filtering.
 */
export async function resolveOpenAlexPublishers(
    publishers: string[],
    options: OpenAlexClientOptions = {},
): Promise<ResolvedPublishers> {
    const fetchFn = options.fetchImpl ?? fetch;
    const ids = new Set<string>();
    const fallbackPatterns = new Set<string>();

    for (const raw of publishers) {
        const cleaned = raw.trim();
        if (!cleaned) continue;
        const key = cleaned.toLowerCase();

        if (/^p\d+$/i.test(cleaned)) {
            ids.add(cleaned.toUpperCase());
            continue;
        }

        const preset = PUBLISHER_PRESETS[key];
        if (preset) {
            for (const id of preset.openalexIds) ids.add(id);
            continue;
        }

        let resolvedViaApi = false;
        try {
            const url = new URL('https://api.openalex.org/publishers');
            url.searchParams.set('search', cleaned);
            url.searchParams.set('per-page', '2');
            if (options.contactEmail) {
                url.searchParams.set('mailto', options.contactEmail);
            }
            if (options.apiKey) {
                url.searchParams.set('api_key', options.apiKey);
            }
            const res = await fetchFn(url, {
                headers: {
                    Accept: 'application/json',
                    'User-Agent': `human-hub-research-paper/1.0 (mailto:${options.contactEmail ?? 'researcher@example.edu'})`,
                },
            });
            if (res.ok) {
                const json = (await res.json()) as {
                    results?: Array<{ id?: string }>;
                };
                const topId = json.results?.[0]?.id?.split('/').pop();
                if (topId && /^P\d+$/i.test(topId)) {
                    ids.add(topId.toUpperCase());
                    resolvedViaApi = true;
                }
            }
        } catch {
            // Fall back to local substring matching
        }

        if (!resolvedViaApi) {
            fallbackPatterns.add(key);
        }
    }

    return {
        openalexIds: Array.from(ids),
        fallbackPatterns: Array.from(fallbackPatterns),
    };
}

/**
 * Searches OpenAlex Works API using structured SearchQuery parameters, including
 * keyword-less facet-only discovery (discipline, publisher, author, year, OA).
 * Automatically falls back to the Crossref Works API if OpenAlex throttles anonymous search.
 */
export async function searchOpenAlex(
    query: SearchQuery,
    options: OpenAlexClientOptions = {},
): Promise<PaperMetadata[]> {
    const url = new URL('https://api.openalex.org/works');

    const searchText = query.terms.join(' ').trim();
    const hasSearchText = searchText.length > 0;

    if (hasSearchText) {
        url.searchParams.set('search', searchText);
        url.searchParams.set('sort', 'relevance_score:desc');
    } else {
        // OpenAlex requires non-relevance sort when `search` is omitted
        url.searchParams.set('sort', 'cited_by_count:desc');
        if (query.sort === 'relevance' && options.onNotice) {
            options.onNotice(
                'No keywords entered — browsing top-cited works matching your active filters.',
            );
        }
    }

    const perPage =
        query.sort === 'citations'
            ? Math.min(Math.max(query.maxResults * 3, 40), 100)
            : Math.min(
                  query.maxResults * (query.publishers && query.publishers.length > 0 ? 2 : 1),
                  100,
              );
    url.searchParams.set('per-page', String(perPage));

    const filters: string[] = [];

    // Apply discipline concept filter when specific discipline(s) are requested
    const targetDisciplines =
        query.disciplines && query.disciplines.length > 0
            ? query.disciplines
            : query.discipline !== 'humanities'
              ? [query.discipline]
              : [];

    if (targetDisciplines.length > 0) {
        const conceptIds = Array.from(
            new Set(targetDisciplines.flatMap((d) => DISCIPLINE_CONCEPT_IDS[d] ?? [])),
        );
        if (conceptIds.length > 0) {
            filters.push(`concepts.id:${conceptIds.join('|')}`);
        }
    }

    // Apply publisher filter via OpenAlex publisher_lineage
    let fallbackPatterns: string[] = [];
    if (query.publishers && query.publishers.length > 0) {
        const resolved = await resolveOpenAlexPublishers(query.publishers, options);
        if (resolved.openalexIds.length > 0) {
            filters.push(
                `primary_location.source.publisher_lineage:${resolved.openalexIds.join('|')}`,
            );
        }
        fallbackPatterns = resolved.fallbackPatterns;
    }

    // Apply author filter via OpenAlex Author ID lookup (fallback to raw_author_name.search)
    if (query.author && query.author.trim()) {
        const authorIds = await resolveOpenAlexAuthorIds(query.author, options);
        if (authorIds.length > 0) {
            filters.push(`authorships.author.id:${authorIds.join('|')}`);
        } else {
            const safeAuthor = query.author.replace(/[,:|]/g, ' ').trim();
            if (safeAuthor) {
                filters.push(`raw_author_name.search:${safeAuthor}`);
            }
        }
    }

    if (query.yearFrom) {
        filters.push(`from_publication_date:${query.yearFrom}-01-01`);
    }
    if (query.yearTo) {
        filters.push(`to_publication_date:${query.yearTo}-12-31`);
    }
    if (query.openAccessOnly) {
        filters.push('is_oa:true');
    }
    if (filters.length > 0) {
        url.searchParams.set('filter', filters.join(','));
    }
    if (options.contactEmail) {
        url.searchParams.set('mailto', options.contactEmail);
    }
    if (options.apiKey) {
        url.searchParams.set('api_key', options.apiKey);
    }

    const res = await fetchOpenAlexWithRetry(url, options);

    if (!res.ok) {
        const canFallback =
            options.fallbackToCrossref !== false &&
            (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504);

        if (canFallback) {
            const notice = options.onNotice ?? ((msg: string) => console.warn(msg));
            notice(
                `[OpenAlex -> Crossref fallback] OpenAlex returned HTTP ${res.status} (${res.statusText || 'throttled'}). Switching to Crossref Works API...` +
                    (options.apiKey
                        ? ''
                        : ' (Tip: set OPENALEX_API_KEY in .env for dedicated OpenAlex quota.)'),
            );
            return searchCrossref(query, {
                contactEmail: options.contactEmail,
                fetchImpl: options.fetchImpl,
            });
        }

        throw new Error(`OpenAlex search failed (${res.status} ${res.statusText}): ${url.toString()}`);
    }

    const json = await res.json();
    const parsed = OpenAlexResponseSchema.parse(json);

    const primaryDiscipline = targetDisciplines[0] ?? query.discipline;
    const papers: PaperMetadata[] = [];
    for (const work of parsed.results) {
        const mapped = mapOpenAlexWorkToMetadata(work, primaryDiscipline);
        if (!mapped) continue;

        if (fallbackPatterns.length > 0) {
            const hay = `${mapped.publisher ?? ''} ${mapped.venue ?? ''} ${mapped.canonicalUrl}`.toLowerCase();
            if (!fallbackPatterns.some((pat) => hay.includes(pat))) {
                continue;
            }
        }

        papers.push(mapped);
        if (query.sort !== 'citations' && papers.length >= query.maxResults) break;
    }

    if (query.sort === 'citations' || !hasSearchText) {
        papers.sort((a, b) => (b.citationCount ?? 0) - (a.citationCount ?? 0));
    }

    return papers.slice(0, query.maxResults);
}

/**
 * Performs forward citation chaining ("Cited by") on an OpenAlex work ID (e.g., "W2741809807").
 */
export async function fetchOpenAlexCitedBy(
    openalexWorkId: string,
    maxResults = 10,
    options: OpenAlexClientOptions = {},
): Promise<PaperMetadata[]> {
    const shortId = openalexWorkId.replace(/^https?:\/\/openalex\.org\//i, '');
    const url = new URL('https://api.openalex.org/works');
    url.searchParams.set('filter', `cites:${shortId}`);
    url.searchParams.set('per-page', String(Math.min(maxResults, 100)));
    url.searchParams.set('sort', 'publication_year:desc');
    if (options.contactEmail) {
        url.searchParams.set('mailto', options.contactEmail);
    }
    if (options.apiKey) {
        url.searchParams.set('api_key', options.apiKey);
    }

    const res = await fetchOpenAlexWithRetry(url, options);
    if (!res.ok) {
        throw new Error(`OpenAlex citation lookup failed (${res.status}): ${shortId}`);
    }

    const parsed = OpenAlexResponseSchema.parse(await res.json());
    return parsed.results
        .map((w) => mapOpenAlexWorkToMetadata(w))
        .filter((p): p is PaperMetadata => p !== null)
        .slice(0, maxResults);
}
