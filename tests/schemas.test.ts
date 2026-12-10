import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mapOpenAlexWorkToMetadata, reconstructAbstract } from '../src/discovery/openalex.js';
import {
    buildPaperId,
    normalizeDoi,
    PaperMetadataSchema,
    sanitizeSlug,
    SearchQuerySchema,
} from '../src/schemas.js';

describe('schemas & canonical identifiers', () => {
    it('normalizes DOIs from URL, prefix, and mixed case', () => {
        assert.equal(
            normalizeDoi('https://doi.org/10.1017/S0003598X00012345.'),
            '10.1017/s0003598x00012345',
        );
        assert.equal(normalizeDoi('doi: 10.1086/678901'), '10.1086/678901');
        assert.equal(normalizeDoi('not-a-doi'), undefined);
    });

    it('builds deterministic paper IDs and filesystem-safe slugs', () => {
        const doiId = buildPaperId('https://doi.org/10.1017/S0003598X24000123');
        assert.equal(doiId, 'doi:10.1017/s0003598x24000123');
        assert.equal(sanitizeSlug(doiId), '10.1017_s0003598x24000123');

        const urlIdA = buildPaperId(undefined, 'https://example.edu/paper/1');
        const urlIdB = buildPaperId(undefined, 'https://EXAMPLE.edu/paper/1');
        assert.equal(urlIdA, urlIdB);
        assert.match(urlIdA, /^url:[a-f0-9]{16}$/);
    });

    it('validates SearchQuerySchema defaults and PaperMetadataSchema', () => {
        const q = SearchQuerySchema.parse({
            discipline: 'archaeology',
            terms: ['"Karahantepe" "Pre-Pottery Neolithic"'],
        });
        assert.equal(q.maxResults, 10);
        assert.equal(q.openAccessOnly, false);

        const meta = PaperMetadataSchema.parse({
            id: 'doi:10.1017/s0003598x24000123',
            doi: '10.1017/s0003598x24000123',
            title: 'Monumental Architecture at Karahantepe',
            authors: [{ name: 'Necmi Karul' }],
            year: 2024,
            canonicalUrl: 'https://www.cambridge.org/core/journals/antiquity/article/test',
            sourceDatabase: 'cambridge',
            scrapedAt: new Date().toISOString(),
        });
        assert.equal(meta.authors[0]?.name, 'Necmi Karul');
    });

    it('reconstructs OpenAlex inverted-index abstracts and maps works', () => {
        const abstract = reconstructAbstract({
            Late: [0],
            Bronze: [1],
            Age: [2],
            collapse: [3],
            reconsidered: [4],
        });
        assert.equal(abstract, 'Late Bronze Age collapse reconsidered');

        const mapped = mapOpenAlexWorkToMetadata(
            {
                id: 'https://openalex.org/W123456',
                doi: 'https://doi.org/10.1093/pastj/gtab001',
                title: 'Late Bronze Age Diplomacy',
                publication_year: 2023,
                publication_date: '2023-05-01',
                cited_by_count: 14,
                authorships: [
                    {
                        author: { display_name: 'Elena Vance' },
                        institutions: [{ display_name: 'CUHK' }],
                    },
                ],
                primary_location: {
                    landing_page_url: 'https://academic.oup.com/past/article/1/2/3',
                    source: {
                        display_name: 'Past & Present',
                        host_organization_name: 'Oxford University Press',
                    },
                },
                best_oa_location: {
                    pdf_url: 'https://academic.oup.com/past/article-pdf/1/2/3/test.pdf',
                },
                biblio: { volume: '259', issue: '1', first_page: '10', last_page: '42' },
                abstract_inverted_index: { Amarna: [0], letters: [1], diplomacy: [2] },
            },
            'history',
        );

        assert.ok(mapped);
        assert.equal(mapped.id, 'doi:10.1093/pastj/gtab001');
        assert.equal(mapped.pages, '10-42');
        assert.equal(mapped.abstract, 'Amarna letters diplomacy');
        assert.equal(mapped.discipline, 'history');
        assert.equal(mapped.oaPdfUrl, 'https://academic.oup.com/past/article-pdf/1/2/3/test.pdf');
    });
});
