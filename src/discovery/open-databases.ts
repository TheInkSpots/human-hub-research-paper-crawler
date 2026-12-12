import { z } from 'zod';
import {
    buildPaperId,
    normalizeDoi,
    PaperMetadataSchema,
    type Discipline,
    type PaperMetadata,
} from '../schemas.js';
import { resolveDoiViaCrossref } from './crossref.js';
import {
    DISCIPLINE_CONCEPT_IDS,
    mapOpenAlexWorkToMetadata,
} from './openalex.js';
import { lookupUnpaywall } from './unpaywall.js';

export type OpenSourceKind = 'native-api' | 'openalex-source' | 'openalex-oa';

export interface OpenDatabasePreset {
    id: string;
    name: string;
    kind: OpenSourceKind;
    disciplineFocus: Discipline | 'all';
    description: string;
    homepage: string;
    requiresApiKey?: boolean;
    openalexSourceIds?: string[];
}

/**
 * Registry of legal, free open-access research databases & repositories requiring
 * NO university login or subscription.
 */
export const OPEN_DATABASE_PRESETS: Record<string, OpenDatabasePreset> = {
    'openalex-oa': {
        id: 'openalex-oa',
        name: 'OpenAlex Open Access',
        kind: 'openalex-oa',
        disciplineFocus: 'all',
        description: 'Global open scholarly catalog filtered to legal OA works with full-text PDFs',
        homepage: 'https://openalex.org/',
    },
    doaj: {
        id: 'doaj',
        name: 'Directory of Open Access Journals (DOAJ)',
        kind: 'native-api',
        disciplineFocus: 'all',
        description: 'Curated index of peer-reviewed open-access journals worldwide (native JSON API)',
        homepage: 'https://doaj.org/',
    },
    zenodo: {
        id: 'zenodo',
        name: 'Zenodo (CERN / OpenAIRE)',
        kind: 'native-api',
        disciplineFocus: 'all',
        description: 'Open repository of research papers, preprints, and datasets with direct PDF downloads',
        homepage: 'https://zenodo.org/',
    },
    core: {
        id: 'core',
        name: 'CORE Open Access Aggregator',
        kind: 'native-api',
        disciplineFocus: 'all',
        description: 'Aggregates open-access full-text research papers globally (optional free CORE_API_KEY)',
        homepage: 'https://core.ac.uk/',
        requiresApiKey: false,
    },
    philpapers: {
        id: 'philpapers',
        name: 'PhilPapers / PhilArchive',
        kind: 'openalex-source',
        disciplineFocus: 'philosophy',
        description: 'Largest open-access philosophy bibliography & e-print archive',
        homepage: 'https://philarchive.org/',
        openalexSourceIds: ['S4306402130'],
    },
    philarchive: {
        id: 'philarchive',
        name: 'PhilArchive / PhilPapers',
        kind: 'openalex-source',
        disciplineFocus: 'philosophy',
        description: 'Alias for PhilPapers / PhilArchive open philosophy archive',
        homepage: 'https://philarchive.org/',
        openalexSourceIds: ['S4306402130'],
    },
    philsci: {
        id: 'philsci',
        name: 'PhilSci-Archive (University of Pittsburgh)',
        kind: 'openalex-source',
        disciplineFocus: 'philosophy',
        description: 'Dedicated open-access preprint archive for philosophy of science',
        homepage: 'https://philsci-archive.pitt.edu/',
        openalexSourceIds: ['S4306401282'],
    },
    ergo: {
        id: 'ergo',
        name: 'Ergo: An Open Access Journal of Philosophy',
        kind: 'openalex-source',
        disciplineFocus: 'philosophy',
        description: 'Peer-reviewed diamond open-access philosophy journal',
        homepage: 'https://journals.publishing.umich.edu/ergo/',
        openalexSourceIds: ['S2738534934'],
    },
    phimp: {
        id: 'phimp',
        name: "Philosophers' Imprint",
        kind: 'openalex-source',
        disciplineFocus: 'philosophy',
        description: 'Peer-reviewed open-access philosophy journal published by Michigan Publishing',
        homepage: 'https://journals.publishing.umich.edu/phimp/',
        openalexSourceIds: ['S988140095'],
    },
    olh: {
        id: 'olh',
        name: 'Open Library of Humanities (OLH)',
        kind: 'openalex-source',
        disciplineFocus: 'humanities',
        description: 'Diamond open-access humanities publisher (zero author or reader fees)',
        homepage: 'https://www.openlibhums.org/',
        openalexSourceIds: ['S4210212096'],
    },
    johd: {
        id: 'johd',
        name: 'Journal of Open Humanities Data',
        kind: 'openalex-source',
        disciplineFocus: 'humanities',
        description: 'Peer-reviewed data papers for history, philosophy, literature & humanities datasets',
        homepage: 'https://openhumanitiesdata.metajnl.com/',
        openalexSourceIds: ['S4210240912'],
    },
    rdjhss: {
        id: 'rdjhss',
        name: 'Research Data Journal for the Humanities and Social Sciences',
        kind: 'openalex-source',
        disciplineFocus: 'humanities',
        description: 'Diamond open-access FAIR humanities & social sciences data journal',
        homepage: 'https://brill.com/view/journals/rdj/rdj-overview.xml',
        openalexSourceIds: ['S4210183794'],
    },
    joad: {
        id: 'joad',
        name: 'Journal of Open Archaeology Data',
        kind: 'openalex-source',
        disciplineFocus: 'archaeology',
        description: 'Peer-reviewed citable open archaeology data papers',
        homepage: 'https://openarchaeologydata.metajnl.com/',
        openalexSourceIds: ['S4306401263'],
    },
    ads: {
        id: 'ads',
        name: 'ADS Library — Archaeology Data Service',
        kind: 'openalex-source',
        disciplineFocus: 'archaeology',
        description: 'Open-access archaeological fieldwork reports, archives, and publications',
        homepage: 'https://archaeologydataservice.ac.uk/',
        openalexSourceIds: ['S7407050729'],
    },
    scienceopen: {
        id: 'scienceopen',
        name: 'ScienceOpen',
        kind: 'openalex-source',
        disciplineFocus: 'all',
        description: 'Open preprints, peer-reviewed research articles, and posters with DOIs',
        homepage: 'https://www.scienceopen.com/',
        openalexSourceIds: ['S2736351211', 'S2764464541'],
    },
};

export function getDefaultOpenSourcesForDiscipline(discipline: Discipline): string[] {
    switch (discipline) {
        case 'philosophy':
            return ['openalex-oa', 'doaj', 'zenodo', 'philpapers', 'philsci', 'ergo', 'phimp'];
        case 'archaeology':
            return ['openalex-oa', 'doaj', 'zenodo', 'joad', 'ads'];
        case 'history':
            return ['openalex-oa', 'doaj', 'zenodo', 'olh', 'johd', 'rdjhss'];
        default:
            return ['openalex-oa', 'doaj', 'zenodo', 'olh', 'johd', 'scienceopen'];
    }
}

export interface OpenDatabaseSearchOptions {
    query: string;
    author?: string;
    sources?: string[];
    discipline?: Discipline;
    yearFrom?: number;
    yearTo?: number;
    limit?: number;
    enrichUnpaywall?: boolean;
    contactEmail?: string;
    coreApiKey?: string;
    openalexApiKey?: string;
    retryDelayMs?: number;
    fetchImpl?: typeof fetch;
}

export interface OpenDatabaseSearchResult {
    papers: PaperMetadata[];
    sourceCounts: Record<string, number>;
    warnings: string[];
}

function safeUrl(value: string | null | undefined): string | undefined {
    if (!value) return undefined;
    try {
        return new URL(value).toString();
    } catch {
        return undefined;
    }
}

function stripHtmlTags(raw: string | undefined): string | undefined {
    if (!raw) return undefined;
    const text = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return text.length > 0 ? text : undefined;
}

function parseYear(raw: string | number | null | undefined): number | undefined {
    if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1000 && raw <= 2100) {
        return raw;
    }
    if (typeof raw === 'string') {
        const m = raw.match(/\b(1\d{3}|20\d{2}|2100)\b/);
        if (m) return Number.parseInt(m[1]!, 10);
    }
    return undefined;
}

function sleep(ms: number): Promise<void> {
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function isLikelyPdfLink(link: { url?: string; content_type?: string }): boolean {
    return (
        link.content_type?.toLowerCase() === 'pdf' ||
        Boolean(link.url?.toLowerCase().includes('.pdf'))
    );
}

// --- 1. DOAJ Native API Client ---

const DoajResponseSchema = z.object({
    results: z
        .array(
            z.object({
                id: z.string().optional(),
                bibjson: z.object({
                    title: z.string().optional(),
                    abstract: z.string().optional(),
                    year: z.union([z.string(), z.number()]).optional(),
                    start_page: z.string().optional(),
                    end_page: z.string().optional(),
                    keywords: z.array(z.string()).optional(),
                    subject: z.array(z.object({ term: z.string().optional() })).optional(),
                    author: z
                        .array(
                            z.object({
                                name: z.string().optional(),
                                affiliation: z.string().optional(),
                                orcid_id: z.string().optional(),
                            }),
                        )
                        .optional(),
                    identifier: z
                        .array(z.object({ type: z.string().optional(), id: z.string().optional() }))
                        .optional(),
                    journal: z
                        .object({
                            title: z.string().optional(),
                            publisher: z.string().optional(),
                            volume: z.string().optional(),
                            number: z.string().optional(),
                        })
                        .optional(),
                    link: z
                        .array(
                            z.object({
                                url: z.string().optional(),
                                type: z.string().optional(),
                                content_type: z.string().optional(),
                            }),
                        )
                        .optional(),
                }),
            }),
        )
        .default([]),
});

export async function searchDoaj(
    options: Pick<
        OpenDatabaseSearchOptions,
        'query' | 'author' | 'discipline' | 'yearFrom' | 'yearTo' | 'limit' | 'contactEmail' | 'fetchImpl'
    >,
): Promise<PaperMetadata[]> {
    const fetchFn = options.fetchImpl ?? fetch;
    const limit = Math.min(options.limit ?? 10, 50);
    const parts: string[] = [];
    if (options.query.trim()) parts.push(options.query.trim());
    if (options.author?.trim()) parts.push(`bibjson.author.name:"${options.author.trim().replace(/"/g, "")}"`);
    if (parts.length === 0 && options.discipline) parts.push(options.discipline);
    const doajQuery = parts.join(" AND ") || "*";
    const url = new URL(`https://doaj.org/api/search/articles/${encodeURIComponent(doajQuery)}`);
    url.searchParams.set('pageSize', String(Math.min(limit * 2, 50)));

    const res = await fetchFn(url, {
        headers: {
            Accept: 'application/json',
            'User-Agent': `human-hub-research-paper/1.0 (mailto:${options.contactEmail ?? 'researcher@example.edu'})`,
        },
    });
    if (!res.ok) {
        throw new Error(`DOAJ search failed (${res.status} ${res.statusText})`);
    }

    const parsed = DoajResponseSchema.parse(await res.json());
    const papers: PaperMetadata[] = [];

    for (const item of parsed.results) {
        const b = item.bibjson;
        const title = b.title?.trim();
        if (!title) continue;

        const year = parseYear(b.year);
        if (options.yearFrom && (!year || year < options.yearFrom)) continue;
        if (options.yearTo && (!year || year > options.yearTo)) continue;

        const doiRaw = b.identifier?.find((i) => i.type?.toLowerCase() === 'doi')?.id;
        const doi = normalizeDoi(doiRaw);

        const links = b.link ?? [];
        const pdfLink =
            links.find((l) => l.content_type?.toLowerCase() === 'pdf' && safeUrl(l.url))?.url ??
            links.find((l) => l.url?.toLowerCase().includes('.pdf') && safeUrl(l.url))?.url;
        // Prefer a non-PDF HTML landing page (or DOI resolver) as canonicalUrl so Playwright
        // fallback never calls page.goto() directly on a raw .pdf binary URL.
        const htmlLandingLink = links.find((l) => safeUrl(l.url) && !isLikelyPdfLink(l))?.url;
        const landingUrl =
            safeUrl(htmlLandingLink) ??
            (doi ? `https://doi.org/${doi}` : undefined) ??
            safeUrl(pdfLink);
        if (!landingUrl) continue;

        const oaPdfUrl = safeUrl(pdfLink);
        const authors = (b.author ?? [])
            .map((a) => ({
                name: a.name?.trim() ?? '',
                orcid: a.orcid_id?.trim() || undefined,
                affiliation: a.affiliation?.trim() || undefined,
            }))
            .filter((a) => a.name.length > 0);

        const keywords = Array.from(
            new Set([
                ...(b.keywords ?? []).map((k) => k.trim()).filter(Boolean),
                ...(b.subject ?? []).map((s) => s.term?.trim() ?? '').filter(Boolean),
            ]),
        );

        const pages =
            b.start_page && b.end_page
                ? `${b.start_page}-${b.end_page}`
                : b.start_page || undefined;

        const meta = PaperMetadataSchema.safeParse({
            id: buildPaperId(doi, landingUrl),
            doi,
            title,
            authors,
            year,
            venue: b.journal?.title?.trim() || undefined,
            volume: b.journal?.volume?.trim() || undefined,
            issue: b.journal?.number?.trim() || undefined,
            pages,
            publisher: b.journal?.publisher?.trim() || 'DOAJ Open Access Journal',
            abstract: stripHtmlTags(b.abstract),
            keywords,
            discipline: options.discipline,
            canonicalUrl: landingUrl,
            sourceDatabase: 'doaj',
            oaPdfUrl,
            pdfUrl: oaPdfUrl,
            referencedDois: [],
            scrapedAt: new Date().toISOString(),
        });

        if (meta.success) {
            papers.push(meta.data);
            if (papers.length >= limit) break;
        }
    }

    return papers;
}

// --- 2. Zenodo (CERN / OpenAIRE) Native API Client ---

const ZenodoRecordSchema = z.object({
    id: z.union([z.number(), z.string()]),
    doi: z.string().optional(),
    links: z
        .object({
            self_html: z.string().optional(),
            html: z.string().optional(),
        })
        .optional(),
    metadata: z.object({
        title: z.string().optional(),
        description: z.string().optional(),
        publication_date: z.string().optional(),
        keywords: z.array(z.string()).optional(),
        creators: z
            .array(
                z.object({
                    name: z.string().optional(),
                    affiliation: z.string().nullable().optional(),
                    orcid: z.string().optional(),
                }),
            )
            .optional(),
        journal: z
            .object({
                title: z.string().optional(),
                volume: z.string().optional(),
                issue: z.string().optional(),
                pages: z.string().optional(),
            })
            .optional(),
    }),
    files: z
        .array(
            z.object({
                key: z.string().optional(),
                type: z.string().optional(),
                links: z.object({ self: z.string().optional() }).optional(),
            }),
        )
        .optional(),
});

const ZenodoResponseSchema = z.object({
    hits: z
        .object({
            hits: z.array(ZenodoRecordSchema).default([]),
        })
        .optional(),
});

function mapZenodoRecordToMetadata(
    hit: z.infer<typeof ZenodoRecordSchema>,
    discipline?: Discipline,
): PaperMetadata | null {
    const m = hit.metadata;
    const title = m.title?.trim();
    if (!title) return null;

    const year = parseYear(m.publication_date);
    const doi = normalizeDoi(hit.doi);
    const landingUrl =
        safeUrl(hit.links?.self_html ?? hit.links?.html) ??
        `https://zenodo.org/records/${hit.id}`;

    const pdfFile = (hit.files ?? []).find(
        (f) =>
            f.key?.toLowerCase().endsWith('.pdf') ||
            f.type?.toLowerCase() === 'pdf',
    );
    const oaPdfUrl = safeUrl(pdfFile?.links?.self);

    const authors = (m.creators ?? [])
        .map((c) => ({
            name: c.name?.trim() ?? '',
            orcid: c.orcid?.trim() || undefined,
            affiliation: c.affiliation?.trim() || undefined,
        }))
        .filter((a) => a.name.length > 0);

    const meta = PaperMetadataSchema.safeParse({
        id: buildPaperId(doi, landingUrl),
        doi,
        title,
        authors,
        year,
        publishedDate: m.publication_date?.trim() || undefined,
        venue: m.journal?.title?.trim() || 'Zenodo',
        volume: m.journal?.volume?.trim() || undefined,
        issue: m.journal?.issue?.trim() || undefined,
        pages: m.journal?.pages?.trim() || undefined,
        publisher: 'Zenodo (CERN / OpenAIRE)',
        abstract: stripHtmlTags(m.description),
        keywords: (m.keywords ?? []).map((k) => k.trim()).filter(Boolean),
        discipline,
        canonicalUrl: landingUrl,
        sourceDatabase: 'zenodo',
        oaPdfUrl,
        pdfUrl: oaPdfUrl,
        referencedDois: [],
        scrapedAt: new Date().toISOString(),
    });

    return meta.success ? meta.data : null;
}

export async function searchZenodo(
    options: Pick<
        OpenDatabaseSearchOptions,
        'query' | 'author' | 'discipline' | 'yearFrom' | 'yearTo' | 'limit' | 'contactEmail' | 'fetchImpl'
    >,
): Promise<PaperMetadata[]> {
    const fetchFn = options.fetchImpl ?? fetch;
    const limit = Math.min(options.limit ?? 10, 50);
    const url = new URL('https://zenodo.org/api/records');
    const parts: string[] = [];
    if (options.query.trim()) parts.push(options.query.trim());
    if (options.author?.trim()) parts.push(`creators.name:"${options.author.trim().replace(/"/g, "")}"`);
    if (parts.length === 0 && options.discipline) parts.push(options.discipline);
    if (parts.length > 0) url.searchParams.set('q', parts.join(" AND "));
    url.searchParams.set('type', 'publication');
    url.searchParams.set('access_right', 'open');
    url.searchParams.set('size', String(Math.min(limit * 2, 50)));

    const res = await fetchFn(url, {
        headers: {
            Accept: 'application/json',
            'User-Agent': `human-hub-research-paper/1.0 (mailto:${options.contactEmail ?? 'researcher@example.edu'})`,
        },
    });
    if (!res.ok) {
        throw new Error(`Zenodo search failed (${res.status} ${res.statusText})`);
    }

    const parsed = ZenodoResponseSchema.parse(await res.json());
    const papers: PaperMetadata[] = [];

    for (const hit of parsed.hits?.hits ?? []) {
        const mapped = mapZenodoRecordToMetadata(hit, options.discipline);
        if (!mapped) continue;
        if (options.yearFrom && (!mapped.year || mapped.year < options.yearFrom)) continue;
        if (options.yearTo && (!mapped.year || mapped.year > options.yearTo)) continue;

        papers.push(mapped);
        if (papers.length >= limit) break;
    }

    return papers;
}

// --- 3. CORE v3 API Client ---

const CoreResponseSchema = z.object({
    results: z
        .array(
            z.object({
                id: z.union([z.number(), z.string()]).optional(),
                doi: z.string().nullable().optional(),
                title: z.string().nullable().optional(),
                abstract: z.string().nullable().optional(),
                yearPublished: z.number().int().nullable().optional(),
                publishedDate: z.string().nullable().optional(),
                publisher: z.string().nullable().optional(),
                downloadUrl: z.string().nullable().optional(),
                sourceFulltextUrls: z.array(z.string()).nullable().optional(),
                links: z
                    .array(z.object({ type: z.string().optional(), url: z.string().optional() }))
                    .nullable()
                    .optional(),
                authors: z
                    .array(z.object({ name: z.string().nullable().optional() }))
                    .nullable()
                    .optional(),
                journals: z
                    .array(z.object({ title: z.string().nullable().optional() }))
                    .nullable()
                    .optional(),
            }),
        )
        .default([]),
});

export async function searchCore(
    options: Pick<
        OpenDatabaseSearchOptions,
        | 'query'
        | 'author'
        | 'discipline'
        | 'yearFrom'
        | 'yearTo'
        | 'limit'
        | 'contactEmail'
        | 'coreApiKey'
        | 'fetchImpl'
    >,
): Promise<PaperMetadata[]> {
    const fetchFn = options.fetchImpl ?? fetch;
    const limit = Math.min(options.limit ?? 10, 50);
    const url = new URL('https://api.core.ac.uk/v3/search/works');
    const coreParts: string[] = [];
    if (options.query.trim()) coreParts.push(options.query.trim());
    if (options.author?.trim()) coreParts.push(`authors:"${options.author.trim().replace(/"/g, "")}"`);
    if (coreParts.length === 0 && options.discipline) coreParts.push(options.discipline);
    url.searchParams.set('q', coreParts.join(" AND ") || "humanities");
    url.searchParams.set('limit', String(limit));

    const headers: Record<string, string> = {
        Accept: 'application/json',
        'User-Agent': `human-hub-research-paper/1.0 (mailto:${options.contactEmail ?? 'researcher@example.edu'})`,
    };
    if (options.coreApiKey) {
        headers.Authorization = `Bearer ${options.coreApiKey}`;
    }

    const res = await fetchFn(url, { headers });
    if (res.status === 429 || res.status === 401) {
        throw new Error(
            `CORE API returned HTTP ${res.status} (set a free CORE_API_KEY in .env for reliable CORE searches)`,
        );
    }
    if (!res.ok) {
        throw new Error(`CORE search failed (${res.status} ${res.statusText})`);
    }

    const parsed = CoreResponseSchema.parse(await res.json());
    const papers: PaperMetadata[] = [];

    for (const item of parsed.results) {
        const title = item.title?.trim();
        if (!title) continue;

        const year = item.yearPublished ?? parseYear(item.publishedDate);
        if (options.yearFrom && (!year || year < options.yearFrom)) continue;
        if (options.yearTo && (!year || year > options.yearTo)) continue;

        const doi = normalizeDoi(item.doi);
        const oaPdfUrl =
            safeUrl(item.downloadUrl) ??
            safeUrl(item.sourceFulltextUrls?.find((u) => u.toLowerCase().includes('.pdf')));
        const landingUrl =
            safeUrl(item.links?.find((l) => l.type === 'display')?.url) ??
            (doi ? `https://doi.org/${doi}` : undefined) ??
            oaPdfUrl;
        if (!landingUrl) continue;

        const authors = (item.authors ?? [])
            .map((a) => ({ name: a.name?.trim() ?? '' }))
            .filter((a) => a.name.length > 0);

        const meta = PaperMetadataSchema.safeParse({
            id: buildPaperId(doi, landingUrl),
            doi,
            title,
            authors,
            year,
            publishedDate: item.publishedDate?.trim() || undefined,
            venue: item.journals?.[0]?.title?.trim() || 'CORE Open Repository',
            publisher: item.publisher?.trim() || 'CORE',
            abstract: stripHtmlTags(item.abstract ?? undefined),
            keywords: [],
            discipline: options.discipline,
            canonicalUrl: landingUrl,
            sourceDatabase: 'core',
            oaPdfUrl,
            pdfUrl: oaPdfUrl,
            referencedDois: [],
            scrapedAt: new Date().toISOString(),
        });

        if (meta.success) {
            papers.push(meta.data);
            if (papers.length >= limit) break;
        }
    }

    return papers;
}

// --- 4. OpenAlex Open-Access & Batched Curated Source Client ---

type OpenAlexRawWork = Parameters<typeof mapOpenAlexWorkToMetadata>[0] & {
    primary_location?: {
        source?: { id?: string | null; display_name?: string | null; host_organization_name?: string | null } | null;
        landing_page_url?: string | null;
        pdf_url?: string | null;
        is_oa?: boolean | null;
    } | null;
    locations?: Array<{
        source?: { id?: string | null } | null;
    }> | null;
};

function normalizeOpenAlexShortId(raw: string | null | undefined): string | undefined {
    if (!raw) return undefined;
    return raw.replace(/^https?:\/\/openalex\.org\//i, '').trim().toUpperCase();
}

async function fetchOpenAlexJsonWithRetry(
    url: URL,
    label: string,
    options: Pick<OpenDatabaseSearchOptions, 'contactEmail' | 'openalexApiKey' | 'retryDelayMs' | 'fetchImpl'>,
): Promise<{ results?: OpenAlexRawWork[] }> {
    const fetchFn = options.fetchImpl ?? fetch;
    const baseRetryMs = options.retryDelayMs ?? 1_000;
    if (options.contactEmail) {
        url.searchParams.set('mailto', options.contactEmail);
    }
    if (options.openalexApiKey) {
        url.searchParams.set('api_key', options.openalexApiKey);
    }

    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const res = await fetchFn(url, {
            headers: {
                Accept: 'application/json',
                'User-Agent': `human-hub-research-paper/1.0 (mailto:${options.contactEmail ?? 'researcher@example.edu'})`,
            },
        });

        if (res.ok) {
            return (await res.json()) as { results?: OpenAlexRawWork[] };
        }

        // Transient upstream errors (502/503/504) — retry politely with backoff
        if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < maxAttempts) {
            await sleep(baseRetryMs * attempt);
            continue;
        }

        // Handle OpenAlex 429 / persistent 503 with actionable guidance
        if (res.status === 429 || res.status === 503) {
            let retryHint = '';
            const retryAfterHeader = res.headers.get('retry-after');
            try {
                const body = (await res.json()) as { message?: string; retryAfter?: number };
                const secs = body.retryAfter ?? (retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : undefined);
                if (secs && Number.isFinite(secs)) {
                    retryHint = ` Retry in ~${secs}s or`;
                }
            } catch {
                if (retryAfterHeader) {
                    retryHint = ` Retry in ~${retryAfterHeader}s or`;
                }
            }
            const keyHint = options.openalexApiKey
                ? 'OpenAlex search cluster is temporarily busy.'
                : `${retryHint} set a free OPENALEX_API_KEY in .env (https://openalex.org/rest-api) to avoid anonymous search throttling.`.trim();
            throw new Error(`${label} returned HTTP ${res.status} (${keyHint})`);
        }

        throw new Error(`${label} search failed (${res.status} ${res.statusText})`);
    }

    throw new Error(`${label} search failed after ${maxAttempts} attempts`);
}

function attributeWorkToPreset(
    work: OpenAlexRawWork,
    presets: OpenDatabasePreset[],
): string {
    const workSourceIds = new Set<string>();
    const primaryId = normalizeOpenAlexShortId(work.primary_location?.source?.id);
    if (primaryId) workSourceIds.add(primaryId);
    for (const loc of work.locations ?? []) {
        const sid = normalizeOpenAlexShortId(loc.source?.id);
        if (sid) workSourceIds.add(sid);
    }

    for (const preset of presets) {
        if (preset.openalexSourceIds?.some((id) => workSourceIds.has(id.toUpperCase()))) {
            return preset.id;
        }
    }
    return presets[0]?.id ?? 'openalex-oa';
}

/**
 * Batches multiple curated OpenAlex source presets (e.g. philpapers, philsci, ergo, phimp)
 * into a SINGLE `api.openalex.org/works` request using pipe-separated `locations.source.id`
 * filters to avoid triggering anonymous search burst rate-limits (HTTP 429/503).
 */
async function searchOpenAlexBatchedSources(
    presets: OpenDatabasePreset[],
    options: Pick<
        OpenDatabaseSearchOptions,
        'query' | 'author' | 'discipline' | 'yearFrom' | 'yearTo' | 'limit' | 'contactEmail' | 'openalexApiKey' | 'retryDelayMs' | 'fetchImpl'
    >,
): Promise<PaperMetadata[]> {
    const allSourceIds = Array.from(
        new Set(presets.flatMap((p) => p.openalexSourceIds ?? [])),
    );
    if (allSourceIds.length === 0) return [];

    const limit = Math.min(options.limit ?? 15, 50);
    const url = new URL('https://api.openalex.org/works');
    if (options.query.trim()) {
        url.searchParams.set('search', options.query.trim());
        url.searchParams.set('sort', 'relevance_score:desc');
    } else {
        url.searchParams.set('sort', 'cited_by_count:desc');
    }
    url.searchParams.set('per-page', String(limit));

    const filters: string[] = [`locations.source.id:${allSourceIds.join('|')}`];
    if (options.author?.trim()) {
        filters.push(`raw_author_name.search:${options.author.trim().replace(/[,:|]/g, " ")}`);
    }
    if (options.yearFrom) filters.push(`from_publication_date:${options.yearFrom}-01-01`);
    if (options.yearTo) filters.push(`to_publication_date:${options.yearTo}-12-31`);
    url.searchParams.set('filter', filters.join(','));

    const label =
        presets.length === 1
            ? presets[0]!.name
            : `OpenAlex curated sources (${presets.map((p) => p.id).join(', ')})`;

    const json = await fetchOpenAlexJsonWithRetry(url, label, options);
    const papers: PaperMetadata[] = [];
    for (const work of json.results ?? []) {
        const mapped = mapOpenAlexWorkToMetadata(work, options.discipline);
        if (!mapped) continue;
        papers.push({
            ...mapped,
            sourceDatabase: attributeWorkToPreset(work, presets),
        });
        if (papers.length >= limit) break;
    }

    return papers;
}

async function searchOpenAlexGeneralOa(
    options: Pick<
        OpenDatabaseSearchOptions,
        'query' | 'author' | 'discipline' | 'yearFrom' | 'yearTo' | 'limit' | 'contactEmail' | 'openalexApiKey' | 'retryDelayMs' | 'fetchImpl'
    >,
): Promise<PaperMetadata[]> {
    const limit = Math.min(options.limit ?? 10, 50);
    const url = new URL('https://api.openalex.org/works');
    if (options.query.trim()) {
        url.searchParams.set('search', options.query.trim());
        url.searchParams.set('sort', 'relevance_score:desc');
    } else {
        url.searchParams.set('sort', 'cited_by_count:desc');
    }
    url.searchParams.set('per-page', String(limit));

    const filters: string[] = ['is_oa:true'];
    if (options.author?.trim()) {
        filters.push(`raw_author_name.search:${options.author.trim().replace(/[,:|]/g, " ")}`);
    }
    if (options.discipline && options.discipline !== 'humanities') {
        const concepts = DISCIPLINE_CONCEPT_IDS[options.discipline] ?? [];
        if (concepts.length > 0) {
            filters.push(`concepts.id:${concepts.join('|')}`);
        }
    }
    if (options.yearFrom) filters.push(`from_publication_date:${options.yearFrom}-01-01`);
    if (options.yearTo) filters.push(`to_publication_date:${options.yearTo}-12-31`);
    url.searchParams.set('filter', filters.join(','));

    const json = await fetchOpenAlexJsonWithRetry(url, 'OpenAlex Open Access', options);
    const papers: PaperMetadata[] = [];
    for (const work of json.results ?? []) {
        const mapped = mapOpenAlexWorkToMetadata(work, options.discipline);
        if (!mapped) continue;
        papers.push({
            ...mapped,
            sourceDatabase: 'openalex-oa',
        });
        if (papers.length >= limit) break;
    }

    return papers;
}

// --- 5. Open DOI Resolver (Zenodo + Crossref + DataCite + Unpaywall) ---

const DataCiteResponseSchema = z.object({
    data: z
        .object({
            id: z.string().optional(),
            attributes: z
                .object({
                    doi: z.string().optional(),
                    url: z.string().optional(),
                    publicationYear: z.number().int().nullable().optional(),
                    publisher: z.string().nullable().optional(),
                    titles: z.array(z.object({ title: z.string().optional() })).optional(),
                    creators: z.array(z.object({ name: z.string().optional() })).optional(),
                    subjects: z.array(z.object({ subject: z.string().optional() })).optional(),
                    descriptions: z.array(z.object({ description: z.string().optional() })).optional(),
                })
                .optional(),
        })
        .optional(),
});

/**
 * Resolves any open-access DOI (including DataCite-minted DOIs like Zenodo `10.5281/zenodo.*`,
 * Figshare, OSF, ADS Library, as well as Crossref DOIs) into full metadata + legal OA PDF URL.
 */
export async function resolveOpenDoi(
    rawDoi: string,
    options: {
        discipline?: Discipline;
        contactEmail?: string;
        fetchImpl?: typeof fetch;
    } = {},
): Promise<PaperMetadata | null> {
    const doi = normalizeDoi(rawDoi);
    if (!doi) return null;

    const fetchFn = options.fetchImpl ?? fetch;
    const contactEmail = options.contactEmail ?? 'researcher@example.edu';
    const userAgent = `human-hub-research-paper/1.0 (mailto:${contactEmail})`;

    // Fast path: Zenodo DOIs (`10.5281/zenodo.<id>`) resolve directly via Zenodo REST API
    // with full metadata AND direct PDF download link (Crossref does not index DataCite Zenodo DOIs).
    const zenodoMatch = doi.match(/^10\.5281\/zenodo\.(\d+)$/i);
    if (zenodoMatch) {
        try {
            const res = await fetchFn(`https://zenodo.org/api/records/${zenodoMatch[1]}`, {
                headers: { Accept: 'application/json', 'User-Agent': userAgent },
            });
            if (res.ok) {
                const parsed = ZenodoRecordSchema.safeParse(await res.json());
                if (parsed.success) {
                    const mapped = mapZenodoRecordToMetadata(parsed.data, options.discipline);
                    if (mapped) return mapped;
                }
            }
        } catch {
            // Fall through to Crossref / DataCite / Unpaywall
        }
    }

    // Standard path: Crossref metadata lookup
    let meta = await resolveDoiViaCrossref(doi, { contactEmail, fetchImpl: fetchFn });

    // Fallback: DataCite REST API (covers Zenodo, Figshare, OSF, ADS Library, Dryad, etc.)
    if (!meta) {
        try {
            const res = await fetchFn(`https://api.datacite.org/dois/${encodeURIComponent(doi)}`, {
                headers: { Accept: 'application/vnd.api+json', 'User-Agent': userAgent },
            });
            if (res.ok) {
                const parsed = DataCiteResponseSchema.safeParse(await res.json());
                const attrs = parsed.success ? parsed.data.data?.attributes : undefined;
                const title = attrs?.titles?.[0]?.title?.trim();
                const landingUrl = safeUrl(attrs?.url) ?? `https://doi.org/${doi}`;
                if (title) {
                    const candidate = PaperMetadataSchema.safeParse({
                        id: buildPaperId(doi, landingUrl),
                        doi,
                        title,
                        authors: (attrs?.creators ?? [])
                            .map((c) => ({ name: c.name?.trim() ?? '' }))
                            .filter((a) => a.name.length > 0),
                        year: attrs?.publicationYear ?? undefined,
                        publisher: attrs?.publisher?.trim() || 'DataCite Open Repository',
                        abstract: stripHtmlTags(attrs?.descriptions?.[0]?.description),
                        keywords: (attrs?.subjects ?? [])
                            .map((s) => s.subject?.trim() ?? '')
                            .filter(Boolean),
                        discipline: options.discipline,
                        canonicalUrl: landingUrl,
                        sourceDatabase: 'datacite',
                        referencedDois: [],
                        scrapedAt: new Date().toISOString(),
                    });
                    if (candidate.success) {
                        meta = candidate.data;
                    }
                }
            }
        } catch {
            // Non-fatal; continue to Unpaywall
        }
    }

    // Enrich with Unpaywall legal free PDF URL
    const unpaywall = await lookupUnpaywall(doi, { contactEmail, fetchImpl: fetchFn });
    if (meta) {
        const oaPdfUrl = unpaywall?.oaPdfUrl ?? meta.oaPdfUrl;
        return {
            ...meta,
            discipline: meta.discipline ?? options.discipline,
            oaPdfUrl,
            pdfUrl: meta.pdfUrl ?? oaPdfUrl,
        };
    }

    if (unpaywall?.oaPdfUrl || unpaywall?.oaLandingUrl) {
        const landingUrl = unpaywall.oaLandingUrl ?? `https://doi.org/${doi}`;
        const candidate = PaperMetadataSchema.safeParse({
            id: buildPaperId(doi, landingUrl),
            doi,
            title: landingUrl,
            authors: [],
            discipline: options.discipline,
            canonicalUrl: landingUrl,
            sourceDatabase: 'unpaywall',
            oaPdfUrl: unpaywall.oaPdfUrl,
            pdfUrl: unpaywall.oaPdfUrl,
            keywords: [],
            referencedDois: [],
            scrapedAt: new Date().toISOString(),
        });
        if (candidate.success) return candidate.data;
    }

    return null;
}

/**
 * Searches multiple free, legal open-access research databases (no university account required):
 * - Runs native APIs (DOAJ, Zenodo, CORE) concurrently.
 * - Batches curated OpenAlex source presets into ONE request and sequences OpenAlex calls
 *   politely to prevent anonymous 429/503 search throttling.
 * - Deduplicates results by canonical DOI/URL, enriches missing OA PDFs via Unpaywall,
 *   and prioritizes direct OA PDF hits.
 */
export async function searchOpenDatabases(
    options: OpenDatabaseSearchOptions,
): Promise<OpenDatabaseSearchResult> {
    const discipline = options.discipline ?? 'humanities';
    const limit = Math.max(1, options.limit ?? 10);
    const enrichUnpaywall = options.enrichUnpaywall ?? true;
    const openAlexGapMs = options.retryDelayMs !== undefined ? Math.min(options.retryDelayMs, 50) : 350;

    const requestedRaw =
        options.sources && options.sources.length > 0
            ? options.sources.map((s) => s.trim().toLowerCase()).filter(Boolean)
            : getDefaultOpenSourcesForDiscipline(discipline);

    const expandedIds = requestedRaw.includes('all')
        ? Object.keys(OPEN_DATABASE_PRESETS).filter((k) => k !== 'philarchive')
        : Array.from(new Set(requestedRaw));

    const nativePresets: OpenDatabasePreset[] = [];
    const openAlexSourcePresets: OpenDatabasePreset[] = [];
    let includeOpenAlexGeneral = false;
    const warnings: string[] = [];

    for (const id of expandedIds) {
        const preset = OPEN_DATABASE_PRESETS[id];
        if (!preset) {
            warnings.push(
                `Unknown open database "${id}". Run "pnpm start open --list-sources" to see valid open databases.`,
            );
            continue;
        }
        if (preset.kind === 'native-api') {
            nativePresets.push(preset);
        } else if (preset.kind === 'openalex-source') {
            openAlexSourcePresets.push(preset);
        } else {
            includeOpenAlexGeneral = true;
        }
    }

    if (nativePresets.length === 0 && openAlexSourcePresets.length === 0 && !includeOpenAlexGeneral) {
        return { papers: [], sourceCounts: {}, warnings };
    }

    const totalLogicalBuckets =
        nativePresets.length + (openAlexSourcePresets.length > 0 ? 1 : 0) + (includeOpenAlexGeneral ? 1 : 0);
    const perSourceLimit = Math.max(3, Math.ceil((limit * 2) / Math.max(1, totalLogicalBuckets)));
    const sourceCounts: Record<string, number> = {};

    // 1. Native API tasks (different servers -> safe to run concurrently)
    const nativeTasks = nativePresets.map(async (preset): Promise<PaperMetadata[]> => {
        try {
            let found: PaperMetadata[];
            if (preset.id === 'doaj') {
                found = await searchDoaj({ ...options, discipline, limit: perSourceLimit });
            } else if (preset.id === 'zenodo') {
                found = await searchZenodo({ ...options, discipline, limit: perSourceLimit });
            } else {
                found = await searchCore({ ...options, discipline, limit: perSourceLimit });
            }
            sourceCounts[preset.id] = found.length;
            return found;
        } catch (err) {
            sourceCounts[preset.id] = 0;
            warnings.push(`[${preset.id}] ${(err as Error).message}`);
            return [];
        }
    });

    // 2. Sequential OpenAlex task (1 batched call for curated sources + optional 1 general OA call)
    const openAlexTask = async (): Promise<PaperMetadata[]> => {
        const collected: PaperMetadata[] = [];

        if (openAlexSourcePresets.length > 0) {
            for (const p of openAlexSourcePresets) {
                sourceCounts[p.id] = 0;
            }
            try {
                const batchLimit = Math.min(Math.max(limit * 2, openAlexSourcePresets.length * 3), 50);
                const found = await searchOpenAlexBatchedSources(openAlexSourcePresets, {
                    ...options,
                    discipline,
                    limit: batchLimit,
                });
                for (const paper of found) {
                    const src = paper.sourceDatabase;
                    sourceCounts[src] = (sourceCounts[src] ?? 0) + 1;
                }
                collected.push(...found);
            } catch (err) {
                const ids = openAlexSourcePresets.map((p) => p.id).join(',');
                warnings.push(`[${ids}] ${(err as Error).message}`);
            }
        }

        if (includeOpenAlexGeneral) {
            if (openAlexSourcePresets.length > 0) {
                await sleep(openAlexGapMs);
            }
            try {
                const found = await searchOpenAlexGeneralOa({
                    ...options,
                    discipline,
                    limit: perSourceLimit,
                });
                sourceCounts['openalex-oa'] = found.length;
                collected.push(...found);
            } catch (err) {
                sourceCounts['openalex-oa'] = 0;
                warnings.push(`[openalex-oa] ${(err as Error).message}`);
            }
        }

        return collected;
    };

    const batchResults = await Promise.all([...nativeTasks, openAlexTask()]);

    // Deduplicate across all open databases while preserving best OA PDF URL & merged keywords
    const merged = new Map<string, PaperMetadata>();
    for (const papers of batchResults) {
        for (const p of papers) {
            const existing = merged.get(p.id);
            if (!existing) {
                merged.set(p.id, p);
            } else {
                merged.set(p.id, {
                    ...existing,
                    oaPdfUrl: existing.oaPdfUrl ?? p.oaPdfUrl,
                    pdfUrl: existing.pdfUrl ?? p.pdfUrl ?? p.oaPdfUrl,
                    abstract: existing.abstract ?? p.abstract,
                    keywords: Array.from(new Set([...existing.keywords, ...p.keywords])),
                });
            }
        }
    }

    const deduped = Array.from(merged.values());

    // Enrich top candidates missing a direct PDF URL via Unpaywall (legal free versions)
    if (enrichUnpaywall) {
        for (const paper of deduped.slice(0, limit * 2)) {
            if (!paper.oaPdfUrl && paper.doi) {
                const upw = await lookupUnpaywall(paper.doi, {
                    contactEmail: options.contactEmail ?? 'researcher@example.edu',
                    fetchImpl: options.fetchImpl,
                });
                if (upw?.oaPdfUrl) {
                    paper.oaPdfUrl = upw.oaPdfUrl;
                    paper.pdfUrl = paper.pdfUrl ?? upw.oaPdfUrl;
                }
            }
        }
    }

    // Prioritize entries with a verified legal OA PDF URL so non-university users get PDFs reliably
    deduped.sort((a, b) => {
        const aHasPdf = a.oaPdfUrl ? 1 : 0;
        const bHasPdf = b.oaPdfUrl ? 1 : 0;
        if (bHasPdf !== aHasPdf) return bHasPdf - aHasPdf;
        return (b.year ?? 0) - (a.year ?? 0);
    });

    return {
        papers: deduped.slice(0, limit),
        sourceCounts,
        warnings,
    };
}
