import { z } from 'zod';
import {
    buildPaperId,
    normalizeDoi,
    PaperMetadataSchema,
    type PaperMetadata,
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
    title: z.array(z.string()).optional(),
    author: z.array(CrossrefAuthorSchema).optional(),
    'container-title': z.array(z.string()).optional(),
    publisher: z.string().optional(),
    volume: z.string().optional(),
    issue: z.string().optional(),
    page: z.string().optional(),
    abstract: z.string().optional(),
    issued: z
        .object({
            'date-parts': z.array(z.array(z.number().int())).optional(),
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

function stripJatsXml(raw: string | undefined): string | undefined {
    if (!raw) return undefined;
    const cleaned = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return cleaned.length > 0 ? cleaned : undefined;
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
    const url = `https://api.crossref.org/works/${encodeURIComponent(doi)}`;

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

    const msg = parsed.data.message;
    const title = msg.title?.[0]?.trim();
    if (!title) return null;

    const dateParts = msg.issued?.['date-parts']?.[0];
    const year = dateParts?.[0];
    const publishedDate = dateParts
        ? dateParts.map((n, i) => (i === 0 ? String(n) : String(n).padStart(2, '0'))).join('-')
        : undefined;

    const authors = (msg.author ?? [])
        .map((a) => ({
            name: a.name?.trim() || [a.given, a.family].filter(Boolean).join(' ').trim(),
            orcid: a.ORCID,
            affiliation: a.affiliation?.[0]?.name,
        }))
        .filter((a) => a.name.length > 0);

    const pdfLink = msg.link?.find((l) => l['content-type']?.includes('pdf'))?.URL;
    const canonicalUrl = msg.URL ?? `https://doi.org/${doi}`;
    const referencedDois = (msg.reference ?? [])
        .map((r) => normalizeDoi(r.DOI))
        .filter((d): d is string => Boolean(d));

    const metadata = PaperMetadataSchema.safeParse({
        id: buildPaperId(doi, canonicalUrl),
        doi,
        title,
        authors,
        year,
        publishedDate,
        venue: msg['container-title']?.[0]?.trim(),
        volume: msg.volume,
        issue: msg.issue,
        pages: msg.page,
        publisher: msg.publisher,
        abstract: stripJatsXml(msg.abstract),
        keywords: [],
        canonicalUrl,
        sourceDatabase: 'crossref',
        pdfUrl: pdfLink,
        citationCount: msg['is-referenced-by-count'],
        referencedDois,
        scrapedAt: new Date().toISOString(),
    });

    return metadata.success ? metadata.data : null;
}
