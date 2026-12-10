import { extractStructuredHtmlArticle } from '../extractors/html-article.js';
import {
    normalizeDoi,
    type Author,
    type PaperMetadata,
    type StructuredArticleBody,
} from '../schemas.js';
import {
    resolveHref,
    type ExtractContext,
    type FullTextTargets,
    type SiteAdapter,
} from './types.js';

function getMetaValues($: ExtractContext['$'], names: string[]): string[] {
    const values: string[] = [];
    for (const name of names) {
        $(`meta[name="${name}"], meta[name="${name.toLowerCase()}"], meta[property="${name}"]`).each(
            (_, el) => {
                const content = $(el).attr('content')?.trim();
                if (content) values.push(content);
            },
        );
    }
    return values;
}

function getFirstMeta($: ExtractContext['$'], names: string[]): string | undefined {
    return getMetaValues($, names)[0];
}

function parseYear(dateStr: string | undefined): number | undefined {
    if (!dateStr) return undefined;
    const match = /\b(1[4-9]\d{2}|20\d{2}|2100)\b/.exec(dateStr);
    return match ? Number.parseInt(match[1], 10) : undefined;
}

interface JsonLdArticle {
    headline?: string;
    name?: string;
    description?: string;
    datePublished?: string;
    sameAs?: string | string[];
    identifier?: string | { value?: string };
    author?: Array<{ name?: string }> | { name?: string };
    isPartOf?: { name?: string };
    publisher?: { name?: string };
}

function extractJsonLdArticle($: ExtractContext['$']): JsonLdArticle | null {
    const scripts = $('script[type="application/ld+json"]');
    for (let i = 0; i < scripts.length; i += 1) {
        const raw = $(scripts[i]).text().trim();
        if (!raw) continue;
        try {
            const parsed = JSON.parse(raw) as unknown;
            const candidates = Array.isArray(parsed)
                ? parsed
                : typeof parsed === 'object' && parsed !== null && '@graph' in parsed
                  ? ((parsed as { '@graph': unknown[] })['@graph'] ?? [])
                  : [parsed];

            for (const item of candidates) {
                if (typeof item !== 'object' || item === null) continue;
                const record = item as Record<string, unknown>;
                const typeVal = record['@type'];
                const types = Array.isArray(typeVal) ? typeVal : [typeVal];
                if (
                    types.some(
                        (t) =>
                            typeof t === 'string' &&
                            /ScholarlyArticle|Article|Book|Chapter/i.test(t),
                    )
                ) {
                    return record as JsonLdArticle;
                }
            }
        } catch {
            // Ignore malformed JSON-LD blocks
        }
    }
    return null;
}

/**
 * Universal academic metadata parser using Highwire Press (`citation_*`),
 * Dublin Core (`DC.*`), OpenGraph (`og:*`), and JSON-LD `ScholarlyArticle`.
 */
export function extractGenericAcademicMetadata(ctx: ExtractContext): Partial<PaperMetadata> {
    const { $, url, canonicalUrl } = ctx;
    const jsonLd = extractJsonLdArticle($);

    const title =
        getFirstMeta($, ['citation_title', 'DC.Title', 'dc.title', 'og:title']) ??
        jsonLd?.headline ??
        jsonLd?.name ??
        $('h1').first().text().replace(/\s+/g, ' ').trim() ??
        undefined;

    const rawDoi =
        getFirstMeta($, ['citation_doi', 'DC.Identifier', 'dc.identifier', 'prism.doi']) ??
        (typeof jsonLd?.identifier === 'string'
            ? jsonLd.identifier
            : jsonLd?.identifier?.value);
    const doi = normalizeDoi(rawDoi);

    const metaAuthorNames = getMetaValues($, ['citation_author', 'DC.Creator', 'dc.creator']);
    const authors: Author[] = [];
    if (metaAuthorNames.length > 0) {
        for (const name of metaAuthorNames) {
            authors.push({ name });
        }
    } else if (jsonLd?.author) {
        const list = Array.isArray(jsonLd.author) ? jsonLd.author : [jsonLd.author];
        for (const a of list) {
            if (a.name?.trim()) authors.push({ name: a.name.trim() });
        }
    }

    const publishedDate =
        getFirstMeta($, [
            'citation_publication_date',
            'citation_online_date',
            'citation_date',
            'DC.Date',
            'dc.date',
            'prism.publicationDate',
        ]) ?? jsonLd?.datePublished;

    const year = parseYear(publishedDate);

    const venue =
        getFirstMeta($, [
            'citation_journal_title',
            'citation_book_title',
            'citation_conference_title',
            'prism.publicationName',
        ]) ?? jsonLd?.isPartOf?.name;

    const publisher =
        getFirstMeta($, ['citation_publisher', 'DC.Publisher', 'dc.publisher']) ??
        jsonLd?.publisher?.name;

    const volume = getFirstMeta($, ['citation_volume', 'prism.volume']);
    const issue = getFirstMeta($, ['citation_issue', 'prism.number']);
    const firstPage = getFirstMeta($, ['citation_firstpage', 'prism.startingPage']);
    const lastPage = getFirstMeta($, ['citation_lastpage', 'prism.endingPage']);
    const pages =
        firstPage && lastPage ? `${firstPage}-${lastPage}` : firstPage || undefined;

    const abstract =
        getFirstMeta($, ['citation_abstract', 'DC.Description', 'dc.description', 'description']) ??
        jsonLd?.description;

    const keywords = getMetaValues($, ['citation_keywords', 'keywords'])
        .flatMap((k) => k.split(/[;,]/))
        .map((k) => k.trim())
        .filter(Boolean);

    const pdfUrl = resolveHref(getFirstMeta($, ['citation_pdf_url']), url);
    const htmlFullTextUrl = resolveHref(
        getFirstMeta($, ['citation_fulltext_html_url', 'citation_html_url']),
        url,
    );

    return {
        doi,
        title: title?.trim() || undefined,
        authors,
        year,
        publishedDate,
        venue,
        volume,
        issue,
        pages,
        publisher,
        abstract: abstract?.trim() || undefined,
        keywords,
        canonicalUrl,
        pdfUrl,
        htmlFullTextUrl,
    };
}

export function findGenericFullTextTargets(ctx: ExtractContext): FullTextTargets {
    const { $, url } = ctx;

    const metaPdf = resolveHref(getFirstMeta($, ['citation_pdf_url']), url);
    const linkPdf = resolveHref(
        $('link[type="application/pdf"]').first().attr('href') ??
            $('a[href$=".pdf"], a[href*="/pdf/"], a[data-article-pdf], a[title*="PDF" i]')
                .first()
                .attr('href'),
        url,
    );

    const htmlFullTextUrl = resolveHref(
        getFirstMeta($, ['citation_fulltext_html_url', 'citation_html_url']),
        url,
    );

    return {
        pdfUrl: metaPdf ?? linkPdf,
        htmlFullTextUrl,
        requiresBrowserClick: false,
    };
}

export class GenericAcademicAdapter implements SiteAdapter {
    public readonly id = 'generic';
    public readonly domains: string[] = [];
    public readonly authStrategy = 'ezproxy' as const;
    public readonly minDelayMs = 8_000;

    public canHandle(_canonicalHost: string): boolean {
        return true;
    }

    public async extractMetadata(ctx: ExtractContext): Promise<Partial<PaperMetadata>> {
        return extractGenericAcademicMetadata(ctx);
    }

    public async findFullTextTargets(ctx: ExtractContext): Promise<FullTextTargets> {
        return findGenericFullTextTargets(ctx);
    }

    public async extractHtmlBody(ctx: ExtractContext): Promise<StructuredArticleBody | null> {
        return extractStructuredHtmlArticle(ctx.html);
    }
}
