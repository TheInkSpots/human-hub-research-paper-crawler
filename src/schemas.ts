import { createHash } from 'node:crypto';
import { z } from 'zod';

export const DisciplineSchema = z.enum([
    'archaeology',
    'history',
    'philosophy',
    'humanities',
]);
export type Discipline = z.infer<typeof DisciplineSchema>;

export const AuthModeSchema = z.enum([
    'open-access-only',
    'ezproxy',
    'shibboleth',
    'campus-vpn',
]);
export type AuthMode = z.infer<typeof AuthModeSchema>;

export const SearchSortSchema = z.enum(['relevance', 'citations']);
export type SearchSort = z.infer<typeof SearchSortSchema>;

export const SearchQuerySchema = z.object({
    discipline: DisciplineSchema.default('humanities'),
    disciplines: z.array(DisciplineSchema).optional(),
    publishers: z.array(z.string().trim().min(1)).optional(),
    author: z.string().trim().min(1).optional(),
    terms: z.array(z.string().trim().min(1)).default([]),
    yearFrom: z.number().int().min(1400).max(2100).optional(),
    yearTo: z.number().int().min(1400).max(2100).optional(),
    openAccessOnly: z.boolean().default(false),
    sort: SearchSortSchema.default('relevance'),
    maxResults: z.number().int().positive().max(200).default(10),
});
export type SearchQuery = z.infer<typeof SearchQuerySchema>;

export const AuthorSchema = z.object({
    name: z.string().trim().min(1),
    orcid: z.string().trim().optional(),
    affiliation: z.string().trim().optional(),
});
export type Author = z.infer<typeof AuthorSchema>;

export const PaperMetadataSchema = z.object({
    id: z.string().min(1),
    doi: z.string().trim().optional(),
    title: z.string().trim().min(1),
    authors: z.array(AuthorSchema).default([]),
    year: z.number().int().min(1000).max(2100).optional(),
    publishedDate: z.string().trim().optional(),
    venue: z.string().trim().optional(),
    volume: z.string().trim().optional(),
    issue: z.string().trim().optional(),
    pages: z.string().trim().optional(),
    publisher: z.string().trim().optional(),
    abstract: z.string().trim().optional(),
    keywords: z.array(z.string().trim().min(1)).default([]),
    discipline: DisciplineSchema.optional(),
    canonicalUrl: z.string().url(),
    sourceDatabase: z.string().trim().min(1),
    oaPdfUrl: z.string().url().optional(),
    pdfUrl: z.string().url().optional(),
    htmlFullTextUrl: z.string().url().optional(),
    citationCount: z.number().int().nonnegative().optional(),
    referencedDois: z.array(z.string().trim().min(1)).default([]),
    openalexId: z.string().trim().optional(),
    scrapedAt: z.string().datetime(),
});
export type PaperMetadata = z.infer<typeof PaperMetadataSchema>;

export const ArtifactRecordSchema = z.object({
    paperId: z.string().min(1),
    format: z.enum(['pdf', 'html']),
    filePath: z.string().min(1),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    byteSize: z.number().int().nonnegative(),
    pageCount: z.number().int().positive().optional(),
    needsOcr: z.boolean().default(false),
    extractedTextPath: z.string().optional(),
    markdownPath: z.string().optional(),
    downloadedAt: z.string().datetime(),
    authModeUsed: AuthModeSchema,
});
export type ArtifactRecord = z.infer<typeof ArtifactRecordSchema>;

export const ArticleSectionSchema = z.object({
    heading: z.string().trim().optional(),
    level: z.number().int().min(1).max(6).default(2),
    paragraphs: z.array(z.string().trim().min(1)),
});
export type ArticleSection = z.infer<typeof ArticleSectionSchema>;

export const StructuredArticleBodySchema = z.object({
    title: z.string().trim().optional(),
    abstract: z.string().trim().optional(),
    sections: z.array(ArticleSectionSchema).default([]),
    footnotes: z.array(z.string().trim().min(1)).default([]),
    references: z.array(z.string().trim().min(1)).default([]),
});
export type StructuredArticleBody = z.infer<typeof StructuredArticleBodySchema>;

export const CrawlStageSchema = z.enum([
    'DISCOVERY_PAGE',
    'ARTICLE_PAGE',
    'PDF_ACQUIRE',
    'HTML_FULLTEXT',
]);
export type CrawlStage = z.infer<typeof CrawlStageSchema>;

export const CrawlUserDataSchema = z.object({
    stage: CrawlStageSchema.default('ARTICLE_PAGE'),
    adapterId: z.string().optional(),
    doi: z.string().optional(),
    paperId: z.string().optional(),
    canonicalUrl: z.string().url(),
    sourceDatabase: z.string().optional(),
    discipline: DisciplineSchema.optional(),
    retryAuthCount: z.number().int().nonnegative().default(0),
    pdfClickSelector: z.string().optional(),
    metadataSeed: PaperMetadataSchema.partial().optional(),
});
export type CrawlUserData = z.infer<typeof CrawlUserDataSchema>;

export const LibGuideDatabaseSchema = z.object({
    name: z.string().trim().min(1),
    url: z.string().url(),
    canonicalUrl: z.string().url().optional(),
    description: z.string().trim().optional(),
    guideUrl: z.string().url(),
    subject: z.string().trim().optional(),
    isProxied: z.boolean().default(false),
});
export type LibGuideDatabase = z.infer<typeof LibGuideDatabaseSchema>;

export const CatalogEntrySchema = z.object({
    metadata: PaperMetadataSchema,
    artifacts: z.array(ArtifactRecordSchema).default([]),
});
export type CatalogEntry = z.infer<typeof CatalogEntrySchema>;

/**
 * Normalizes a DOI string into canonical lowercase form without URL prefixes.
 * Examples:
 * - "https://doi.org/10.1017/S0003598X00012345" -> "10.1017/s0003598x00012345"
 * - "doi:10.1086/123456" -> "10.1086/123456"
 */
export function normalizeDoi(raw: string | undefined | null): string | undefined {
    if (!raw) return undefined;
    const trimmed = raw
        .trim()
        .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
        .replace(/^doi:\s*/i, '')
        .replace(/[.,;)\]]+$/, '')
        .trim();

    if (!/^10\.\d{4,9}\/\S+$/i.test(trimmed)) {
        return undefined;
    }

    return trimmed.toLowerCase();
}

/**
 * Builds a deterministic, filesystem-safe canonical paper ID from DOI or URL.
 */
export function buildPaperId(doi?: string, canonicalUrl?: string): string {
    const normalized = normalizeDoi(doi);
    if (normalized) {
        return `doi:${normalized}`;
    }
    const base = (canonicalUrl ?? 'unknown').trim().toLowerCase();
    const hash = createHash('sha256').update(base).digest('hex').slice(0, 16);
    return `url:${hash}`;
}

/**
 * Converts a paper ID (e.g., "doi:10.1017/s0003598x24000123") into a safe folder slug.
 */
export function sanitizeSlug(paperId: string): string {
    return paperId
        .replace(/^doi:/, '')
        .replace(/^url:/, 'url_')
        .replace(/^upload:/, 'upload_')
        .replace(/[^a-zA-Z0-9._-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 120);
}

/**
 * Generates a readable, deterministic storage folder slug from title + paper ID.
 */
export function slugifyTitle(title: string, paperId: string): string {
    const base = title
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64);
    const suffix = createHash('sha256').update(paperId).digest('hex').slice(0, 8);
    return base ? `${base}-${suffix}` : sanitizeSlug(paperId);
}
