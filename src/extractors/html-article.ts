import * as cheerio from 'cheerio';
import {
    StructuredArticleBodySchema,
    type ArticleSection,
    type StructuredArticleBody,
} from '../schemas.js';

export interface HtmlExtractionSelectors {
    articleRoot?: string[];
    title?: string[];
    abstract?: string[];
    footnotes?: string[];
    references?: string[];
    exclude?: string[];
}

const DEFAULT_SELECTORS: Required<HtmlExtractionSelectors> = {
    articleRoot: [
        'article',
        'main .article-body',
        '.article__body',
        '.article-section-wrapper',
        '#body',
        '.fulltext-view',
        '.document-text',
        'main',
    ],
    title: [
        'h1.article-title',
        'h1.title',
        '.wi-article-title',
        'article h1',
        'h1',
    ],
    abstract: [
        '.abstract',
        '#abstract',
        '[data-testid="abstract"]',
        'section.abstract',
        '.article-abstract',
    ],
    footnotes: [
        '.footnotes li',
        '.footnote',
        '#footnotes li',
        'section[role="doc-endnotes"] li',
        '.endnotes li',
        'aside[role="doc-footnote"]',
    ],
    references: [
        '.references li',
        '#references li',
        '.ref-list li',
        '.bibliography li',
        'section[role="doc-bibliography"] li',
        '[data-testid="reference"]',
    ],
    exclude: [
        'script',
        'style',
        'noscript',
        'nav',
        'header',
        'footer',
        '.cookie-banner',
        '.advertisement',
        '.share-buttons',
        '.citation-tools',
        '.references',
        '#references',
        '.ref-list',
        '.footnotes',
        '#footnotes',
    ],
};

function cleanText(text: string): string {
    return text.replace(/\s+/g, ' ').trim();
}

function selectFirstNonEmpty($: cheerio.CheerioAPI, selectors: string[]) {
    for (const sel of selectors) {
        const found = $(sel).first();
        if (found.length > 0 && cleanText(found.text()).length > 0) {
            return found;
        }
    }
    return $([]);
}

function collectListItems($: cheerio.CheerioAPI, selectors: string[]): string[] {
    const items: string[] = [];
    const seen = new Set<string>();
    for (const sel of selectors) {
        $(sel).each((_, el) => {
            const text = cleanText($(el).text());
            if (text.length > 0 && !seen.has(text)) {
                seen.add(text);
                items.push(text);
            }
        });
        if (items.length > 0) break;
    }
    return items;
}

/**
 * Extracts structured full-text sections, footnotes, and references from an HTML article.
 */
export function extractStructuredHtmlArticle(
    html: string,
    customSelectors: HtmlExtractionSelectors = {},
): StructuredArticleBody | null {
    const $ = cheerio.load(html);

    const selectors: Required<HtmlExtractionSelectors> = {
        articleRoot: [...(customSelectors.articleRoot ?? []), ...DEFAULT_SELECTORS.articleRoot],
        title: [...(customSelectors.title ?? []), ...DEFAULT_SELECTORS.title],
        abstract: [...(customSelectors.abstract ?? []), ...DEFAULT_SELECTORS.abstract],
        footnotes: [...(customSelectors.footnotes ?? []), ...DEFAULT_SELECTORS.footnotes],
        references: [...(customSelectors.references ?? []), ...DEFAULT_SELECTORS.references],
        exclude: [...(customSelectors.exclude ?? []), ...DEFAULT_SELECTORS.exclude],
    };

    const title = cleanText(selectFirstNonEmpty($, selectors.title).text()) || undefined;
    const abstract = cleanText(selectFirstNonEmpty($, selectors.abstract).text()) || undefined;
    const footnotes = collectListItems($, selectors.footnotes);
    const references = collectListItems($, selectors.references);

    const root = selectFirstNonEmpty($, selectors.articleRoot);
    if (root.length === 0) {
        if (!title && !abstract) return null;
        return StructuredArticleBodySchema.parse({
            title,
            abstract,
            sections: [],
            footnotes,
            references,
        });
    }

    // Clone root so removing excluded blocks does not destroy footnotes/references already read
    const working = root.clone();
    for (const ex of selectors.exclude) {
        working.find(ex).remove();
    }

    const sections: ArticleSection[] = [];
    let currentSection: ArticleSection = { level: 2, paragraphs: [] };

    const flushCurrent = () => {
        if (currentSection.paragraphs.length > 0 || currentSection.heading) {
            sections.push(currentSection);
        }
        currentSection = { level: 2, paragraphs: [] };
    };

    working.find('h2, h3, h4, p, blockquote').each((_, el) => {
        const tag = (el.type === 'tag' ? el.name : '').toLowerCase();
        const text = cleanText($(el).text());
        if (!text) return;

        if (tag === 'h2' || tag === 'h3' || tag === 'h4') {
            flushCurrent();
            currentSection = {
                heading: text,
                level: Number.parseInt(tag.slice(1), 10),
                paragraphs: [],
            };
        } else if (tag === 'blockquote') {
            currentSection.paragraphs.push(`> ${text}`);
        } else {
            // Skip duplicate abstract paragraph if identical
            if (abstract && text === abstract) return;
            currentSection.paragraphs.push(text);
        }
    });
    flushCurrent();

    const nonEmptySections = sections.filter((s) => s.paragraphs.length > 0);
    if (nonEmptySections.length === 0 && !abstract && references.length === 0) {
        return null;
    }

    return StructuredArticleBodySchema.parse({
        title,
        abstract,
        sections: nonEmptySections,
        footnotes,
        references,
    });
}

/**
 * Renders a StructuredArticleBody into clean, readable Markdown.
 */
export function renderArticleToMarkdown(body: StructuredArticleBody): string {
    const lines: string[] = [];

    if (body.title) {
        lines.push(`# ${body.title}`, '');
    }

    if (body.abstract) {
        lines.push('## Abstract', '', body.abstract, '');
    }

    for (const section of body.sections) {
        if (section.heading) {
            const hashes = '#'.repeat(Math.min(Math.max(section.level, 2), 6));
            lines.push(`${hashes} ${section.heading}`, '');
        }
        for (const p of section.paragraphs) {
            lines.push(p, '');
        }
    }

    if (body.footnotes.length > 0) {
        lines.push('## Footnotes', '');
        body.footnotes.forEach((note, idx) => {
            lines.push(`${idx + 1}. ${note}`);
        });
        lines.push('');
    }

    if (body.references.length > 0) {
        lines.push('## References', '');
        body.references.forEach((ref, idx) => {
            lines.push(`${idx + 1}. ${ref}`);
        });
        lines.push('');
    }

    return lines.join('\n').trim() + '\n';
}
