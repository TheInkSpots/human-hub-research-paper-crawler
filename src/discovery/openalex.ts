import { z } from 'zod';
import {
    buildPaperId,
    normalizeDoi,
    PaperMetadataSchema,
    type Discipline,
    type PaperMetadata,
    type SearchQuery,
} from '../schemas.js';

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
    fetchImpl?: typeof fetch;
}

/**
 * Searches OpenAlex Works API using structured SearchQuery parameters.
 */
export async function searchOpenAlex(
    query: SearchQuery,
    options: OpenAlexClientOptions = {},
): Promise<PaperMetadata[]> {
    const fetchFn = options.fetchImpl ?? fetch;
    const url = new URL('https://api.openalex.org/works');

    url.searchParams.set('search', query.terms.join(' '));
    url.searchParams.set('per-page', String(Math.min(query.maxResults, 100)));
    url.searchParams.set('sort', 'relevance_score:desc');

    const filters: string[] = [];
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

    const res = await fetchFn(url, {
        headers: {
            Accept: 'application/json',
            'User-Agent': `human-hub-research-paper/1.0 (mailto:${options.contactEmail ?? 'researcher@example.edu'})`,
        },
    });

    if (!res.ok) {
        throw new Error(`OpenAlex search failed (${res.status} ${res.statusText}): ${url.toString()}`);
    }

    const json = await res.json();
    const parsed = OpenAlexResponseSchema.parse(json);

    const papers: PaperMetadata[] = [];
    for (const work of parsed.results) {
        const mapped = mapOpenAlexWorkToMetadata(work, query.discipline);
        if (mapped) {
            papers.push(mapped);
        }
        if (papers.length >= query.maxResults) break;
    }

    return papers;
}

/**
 * Performs forward citation chaining ("Cited by") on an OpenAlex work ID (e.g., "W2741809807").
 */
export async function fetchOpenAlexCitedBy(
    openalexWorkId: string,
    maxResults = 10,
    options: OpenAlexClientOptions = {},
): Promise<PaperMetadata[]> {
    const fetchFn = options.fetchImpl ?? fetch;
    const shortId = openalexWorkId.replace(/^https?:\/\/openalex\.org\//i, '');
    const url = new URL('https://api.openalex.org/works');
    url.searchParams.set('filter', `cites:${shortId}`);
    url.searchParams.set('per-page', String(Math.min(maxResults, 100)));
    url.searchParams.set('sort', 'publication_year:desc');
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
        throw new Error(`OpenAlex citation lookup failed (${res.status}): ${shortId}`);
    }

    const parsed = OpenAlexResponseSchema.parse(await res.json());
    return parsed.results
        .map((w) => mapOpenAlexWorkToMetadata(w))
        .filter((p): p is PaperMetadata => p !== null)
        .slice(0, maxResults);
}
