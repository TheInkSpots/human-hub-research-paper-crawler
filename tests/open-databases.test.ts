import assert from 'node:assert/strict';
import test from 'node:test';
import { isOpenRepositoryHost } from '../src/auth/proxy-url.js';
import {
    getDefaultOpenSourcesForDiscipline,
    OPEN_DATABASE_PRESETS,
    resolveOpenDoi,
    searchCore,
    searchDoaj,
    searchOpenDatabases,
    searchZenodo,
} from '../src/discovery/open-databases.js';

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
    });
}

test('searchDoaj parses DOAJ bibjson, prefers HTML/DOI canonicalUrl over PDF link, and applies year filters', async () => {
    const requestedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
        requestedUrls.push(String(input));
        return jsonResponse({
            results: [
                {
                    id: 'doaj-1',
                    bibjson: {
                        title: 'Aristotle and Civic Phronesis',
                        abstract: '<p>An open-access study on practical wisdom.</p>',
                        year: '2022',
                        start_page: '12',
                        end_page: '34',
                        keywords: ['phronesis', 'Aristotle'],
                        subject: [{ term: 'Philosophy' }],
                        author: [{ name: 'Elena Rostova', affiliation: 'Athens University' }],
                        identifier: [{ type: 'doi', id: 'https://doi.org/10.5555/doaj.2022.01' }],
                        journal: {
                            title: 'Open Philosophy Journal',
                            publisher: 'Open Humanities Press',
                            volume: '5',
                            number: '2',
                        },
                        link: [
                            { url: 'https://doaj-journal.org/article/1.pdf', type: 'fulltext', content_type: 'PDF' },
                            { url: 'https://doaj-journal.org/article/1', type: 'fulltext', content_type: 'HTML' },
                        ],
                    },
                },
                {
                    id: 'doaj-pdf-only',
                    bibjson: {
                        title: 'PDF Link Only With DOI',
                        year: '2025',
                        identifier: [{ type: 'doi', id: '10.22054/jclr.2025.75807.2779' }],
                        link: [{ url: 'https://jclr.example.org/article.pdf', type: 'fulltext', content_type: 'PDF' }],
                    },
                },
                {
                    id: 'doaj-old',
                    bibjson: {
                        title: 'Older Pre-2000 Article',
                        year: '1995',
                        link: [{ url: 'https://doaj-journal.org/old', type: 'fulltext' }],
                    },
                },
            ],
        });
    };

    const papers = await searchDoaj({
        query: 'Aristotle phronesis',
        discipline: 'philosophy',
        yearFrom: 2010,
        limit: 5,
        fetchImpl: mockFetch,
    });

    assert.equal(requestedUrls.length, 1);
    assert.ok(requestedUrls[0]!.includes('doaj.org/api/search/articles/'));
    assert.equal(papers.length, 2);
    assert.equal(papers[0]!.doi, '10.5555/doaj.2022.01');
    assert.equal(papers[0]!.canonicalUrl, 'https://doaj-journal.org/article/1');
    assert.equal(papers[0]!.oaPdfUrl, 'https://doaj-journal.org/article/1.pdf');
    assert.equal(papers[0]!.pages, '12-34');
    assert.equal(papers[0]!.abstract, 'An open-access study on practical wisdom.');
    assert.equal(papers[0]!.sourceDatabase, 'doaj');
    assert.deepEqual(papers[0]!.keywords, ['phronesis', 'Aristotle', 'Philosophy']);

    // When DOAJ only has a PDF link + DOI, canonicalUrl falls back to DOI resolver instead of raw .pdf
    assert.equal(papers[1]!.canonicalUrl, 'https://doi.org/10.22054/jclr.2025.75807.2779');
    assert.equal(papers[1]!.oaPdfUrl, 'https://jclr.example.org/article.pdf');
});

test('searchZenodo parses open publication hits and extracts direct PDF file link', async () => {
    let seenAcceptHeader: string | undefined;
    const mockFetch: typeof fetch = async (_input, init) => {
        const headers = init?.headers as Record<string, string> | undefined;
        seenAcceptHeader = headers?.Accept;
        return jsonResponse({
            hits: {
                hits: [
                    {
                        id: 987654,
                        doi: '10.5281/zenodo.987654',
                        links: { self_html: 'https://zenodo.org/records/987654' },
                        metadata: {
                            title: 'Bronze Age Trade Routes Dataset & Paper',
                            description: '<p>Fieldwork synthesis.</p>',
                            publication_date: '2023-06-15',
                            keywords: ['Bronze Age', 'Archaeology'],
                            creators: [{ name: 'Dr. Marcus Vance', orcid: '0000-0001-2345-6789' }],
                        },
                        files: [
                            {
                                key: 'readme.txt',
                                type: 'txt',
                                links: { self: 'https://zenodo.org/api/records/987654/files/readme.txt/content' },
                            },
                            {
                                key: 'bronze_age_paper.pdf',
                                type: 'pdf',
                                links: { self: 'https://zenodo.org/api/records/987654/files/bronze_age_paper.pdf/content' },
                            },
                        ],
                    },
                ],
            },
        });
    };

    const papers = await searchZenodo({
        query: 'Bronze Age trade',
        discipline: 'archaeology',
        limit: 5,
        fetchImpl: mockFetch,
    });

    assert.equal(seenAcceptHeader, 'application/json');
    assert.equal(papers.length, 1);
    assert.equal(papers[0]!.doi, '10.5281/zenodo.987654');
    assert.equal(
        papers[0]!.oaPdfUrl,
        'https://zenodo.org/api/records/987654/files/bronze_age_paper.pdf/content',
    );
    assert.equal(papers[0]!.year, 2023);
    assert.equal(papers[0]!.sourceDatabase, 'zenodo');
});

test('searchCore passes Bearer API key and raises helpful error on HTTP 429', async () => {
    let authHeader: string | undefined;
    const okFetch: typeof fetch = async (_input, init) => {
        const headers = init?.headers as Record<string, string> | undefined;
        authHeader = headers?.Authorization;
        return jsonResponse({
            results: [
                {
                    id: 42,
                    doi: '10.1234/core.42',
                    title: 'Open Access Humanities Survey',
                    yearPublished: 2024,
                    downloadUrl: 'https://core.ac.uk/download/pdf/42.pdf',
                    authors: [{ name: 'A. Scholar' }],
                },
            ],
        });
    };

    const papers = await searchCore({
        query: 'humanities',
        coreApiKey: 'test-secret-key',
        fetchImpl: okFetch,
    });

    assert.equal(authHeader, 'Bearer test-secret-key');
    assert.equal(papers.length, 1);
    assert.equal(papers[0]!.oaPdfUrl, 'https://core.ac.uk/download/pdf/42.pdf');

    const rateLimitedFetch: typeof fetch = async () => jsonResponse({ message: 'Too Many Requests' }, 429);
    await assert.rejects(
        () => searchCore({ query: 'humanities', fetchImpl: rateLimitedFetch }),
        /CORE_API_KEY/,
    );
});

test('searchOpenDatabases batches OpenAlex curated sources into 1 request, retries transient 503, deduplicates, and isolates errors', async () => {
    const sharedDoi = '10.9999/shared.open.2023';
    let openAlexCallCount = 0;

    const mockFetch: typeof fetch = async (input) => {
        const urlStr = String(input);

        // DOAJ returns paper WITHOUT direct PDF link
        if (urlStr.startsWith('https://doaj.org/api/search/articles/')) {
            return jsonResponse({
                results: [
                    {
                        id: 'd1',
                        bibjson: {
                            title: 'Shared Philosophy Paper',
                            year: '2023',
                            keywords: ['ethics'],
                            identifier: [{ type: 'doi', id: sharedDoi }],
                            link: [{ url: 'https://example-oa.org/shared', content_type: 'HTML' }],
                        },
                    },
                    {
                        id: 'd2',
                        bibjson: {
                            title: 'Needs Unpaywall Lookup Paper',
                            year: '2024',
                            identifier: [{ type: 'doi', id: '10.9999/upw.2024' }],
                            link: [{ url: 'https://example-oa.org/upw-paper', content_type: 'HTML' }],
                        },
                    },
                ],
            });
        }

        // Zenodo returns the same DOI WITH a direct PDF link & additional keyword
        if (urlStr.startsWith('https://zenodo.org/api/records')) {
            return jsonResponse({
                hits: {
                    hits: [
                        {
                            id: 101,
                            doi: sharedDoi,
                            links: { self_html: 'https://zenodo.org/records/101' },
                            metadata: {
                                title: 'Shared Philosophy Paper',
                                publication_date: '2023-02-01',
                                keywords: ['virtue'],
                            },
                            files: [
                                {
                                    key: 'shared.pdf',
                                    type: 'pdf',
                                    links: { self: 'https://zenodo.org/api/records/101/files/shared.pdf/content' },
                                },
                            ],
                        },
                    ],
                },
            });
        }

        // Batched OpenAlex source filter combines philpapers + ergo into ONE call; simulate 1 transient 503 then 200
        if (urlStr.startsWith('https://api.openalex.org/works')) {
            openAlexCallCount += 1;
            assert.ok(urlStr.includes('S4306402130'));
            assert.ok(urlStr.includes('S2738534934'));
            assert.ok(urlStr.includes('api_key=oa-key-123'));
            if (openAlexCallCount === 1) {
                return jsonResponse({ error: 'temporary overload' }, 503);
            }
            return jsonResponse({
                results: [
                    {
                        id: 'https://openalex.org/W555',
                        doi: 'https://doi.org/10.9999/philarchive.2021',
                        display_name: 'PhilArchive Open Preprint',
                        publication_year: 2021,
                        primary_location: {
                            source: { id: 'https://openalex.org/S4306402130', display_name: 'PhilPapers' },
                            landing_page_url: 'https://philarchive.org/rec/TEST1',
                            pdf_url: null,
                        },
                        authorships: [{ author: { display_name: 'K. Thinker' } }],
                    },
                    {
                        id: 'https://openalex.org/W777',
                        doi: 'https://doi.org/10.3998/ergo.7956',
                        display_name: 'Aristotle on Misperceiving',
                        publication_year: 2025,
                        primary_location: {
                            source: { id: 'https://openalex.org/S2738534934', display_name: 'Ergo' },
                            landing_page_url: 'https://journals.publishing.umich.edu/ergo/article/id/7956/',
                            pdf_url: 'https://journals.publishing.umich.edu/ergo/article/id/7956/download/pdf/',
                        },
                        authorships: [{ author: { display_name: 'M. Philosopher' } }],
                    },
                ],
            });
        }

        // CORE fails with 429 — must NOT break the whole search
        if (urlStr.startsWith('https://api.core.ac.uk/v3/search/works')) {
            return jsonResponse({ error: 'rate limited' }, 429);
        }

        // Unpaywall enriches 10.9999/upw.2024
        if (urlStr.startsWith('https://api.unpaywall.org/v2/')) {
            if (urlStr.includes('10.9999%2Fupw.2024')) {
                return jsonResponse({
                    doi: '10.9999/upw.2024',
                    is_oa: true,
                    best_oa_location: {
                        url_for_pdf: 'https://repo.example.org/upw-2024.pdf',
                        url_for_landing_page: 'https://repo.example.org/upw-2024',
                    },
                });
            }
            return jsonResponse({ doi: 'other', is_oa: false, best_oa_location: null });
        }

        return new Response('Not Found', { status: 404 });
    };

    const result = await searchOpenDatabases({
        query: 'virtue ethics',
        sources: ['doaj', 'zenodo', 'philpapers', 'ergo', 'core'],
        discipline: 'philosophy',
        limit: 10,
        enrichUnpaywall: true,
        contactEmail: 'test@example.edu',
        openalexApiKey: 'oa-key-123',
        retryDelayMs: 1,
        fetchImpl: mockFetch,
    });

    // OpenAlex batched request was retried once after 503 and succeeded on attempt 2
    assert.equal(openAlexCallCount, 2);
    assert.equal(result.sourceCounts.doaj, 2);
    assert.equal(result.sourceCounts.zenodo, 1);
    assert.equal(result.sourceCounts.philpapers, 1);
    assert.equal(result.sourceCounts.ergo, 1);
    assert.equal(result.sourceCounts.core, 0);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0]!, /\[core\]/);

    // 4 unique papers after merging sharedDoi from DOAJ + Zenodo
    assert.equal(result.papers.length, 4);

    const mergedShared = result.papers.find((p) => p.doi === sharedDoi);
    assert.ok(mergedShared);
    assert.equal(
        mergedShared.oaPdfUrl,
        'https://zenodo.org/api/records/101/files/shared.pdf/content',
    );
    assert.deepEqual(mergedShared.keywords.sort(), ['ethics', 'virtue']);

    const ergoPaper = result.papers.find((p) => p.doi === '10.3998/ergo.7956');
    assert.ok(ergoPaper);
    assert.equal(ergoPaper.sourceDatabase, 'ergo');

    // Papers with direct OA PDFs must sort ahead of landing-page-only papers
    assert.ok(result.papers[0]!.oaPdfUrl);
    assert.ok(result.papers[1]!.oaPdfUrl);
    assert.ok(result.papers[2]!.oaPdfUrl);
    assert.equal(result.papers[3]!.oaPdfUrl, undefined);
    assert.equal(result.papers[3]!.sourceDatabase, 'philpapers');
});

test('resolveOpenDoi resolves Zenodo DOIs directly and falls back to DataCite for non-Crossref DOIs', async () => {
    const mockFetch: typeof fetch = async (input) => {
        const urlStr = String(input);

        if (urlStr === 'https://zenodo.org/api/records/22640920') {
            return jsonResponse({
                id: 22640920,
                doi: '10.5281/zenodo.22640920',
                links: { self_html: 'https://zenodo.org/records/22640920' },
                metadata: {
                    title: 'Aristotelian Teleology and Statecraft',
                    publication_date: '2026-01-10',
                    creators: [{ name: 'J. Author' }],
                },
                files: [
                    {
                        key: 'paper.pdf',
                        type: 'pdf',
                        links: { self: 'https://zenodo.org/api/records/22640920/files/paper.pdf/content' },
                    },
                ],
            });
        }

        if (urlStr.startsWith('https://api.crossref.org/works/')) {
            return new Response('Not Found', { status: 404 });
        }

        if (urlStr.startsWith('https://api.datacite.org/dois/')) {
            return jsonResponse({
                data: {
                    id: '10.5284/1000123',
                    attributes: {
                        doi: '10.5284/1000123',
                        url: 'https://archaeologydataservice.ac.uk/archives/view/1000123',
                        publicationYear: 2022,
                        publisher: 'Archaeology Data Service',
                        titles: [{ title: 'Roman Villa Excavation Archive' }],
                        creators: [{ name: 'A. Archaeologist' }],
                    },
                },
            });
        }

        if (urlStr.startsWith('https://api.unpaywall.org/v2/')) {
            return jsonResponse({ doi: '10.5284/1000123', is_oa: false, best_oa_location: null });
        }

        return new Response('Not Found', { status: 404 });
    };

    const zenodo = await resolveOpenDoi('10.5281/zenodo.22640920', {
        discipline: 'philosophy',
        fetchImpl: mockFetch,
    });
    assert.ok(zenodo);
    assert.equal(zenodo.title, 'Aristotelian Teleology and Statecraft');
    assert.equal(zenodo.year, 2026);
    assert.equal(zenodo.sourceDatabase, 'zenodo');
    assert.equal(
        zenodo.oaPdfUrl,
        'https://zenodo.org/api/records/22640920/files/paper.pdf/content',
    );

    const ads = await resolveOpenDoi('10.5284/1000123', {
        discipline: 'archaeology',
        fetchImpl: mockFetch,
    });
    assert.ok(ads);
    assert.equal(ads.title, 'Roman Villa Excavation Archive');
    assert.equal(ads.sourceDatabase, 'datacite');
    assert.equal(ads.publisher, 'Archaeology Data Service');
});

test('getDefaultOpenSourcesForDiscipline returns valid discipline-specific open databases', () => {
    for (const discipline of ['philosophy', 'archaeology', 'history', 'humanities'] as const) {
        const sources = getDefaultOpenSourcesForDiscipline(discipline);
        assert.ok(sources.length >= 4);
        for (const id of sources) {
            assert.ok(OPEN_DATABASE_PRESETS[id], `Preset "${id}" must exist`);
        }
    }
    assert.ok(getDefaultOpenSourcesForDiscipline('philosophy').includes('philpapers'));
    assert.ok(getDefaultOpenSourcesForDiscipline('philosophy').includes('ergo'));
    assert.ok(getDefaultOpenSourcesForDiscipline('archaeology').includes('joad'));
    assert.ok(getDefaultOpenSourcesForDiscipline('archaeology').includes('ads'));
    assert.ok(getDefaultOpenSourcesForDiscipline('history').includes('olh'));
});

test('open-access hosts are recognized as non-proxied open repositories', () => {
    const openHosts = [
        'doaj.org',
        'zenodo.org',
        'philarchive.org',
        'www.openlibhums.org',
        'openhumanitiesdata.metajnl.com',
        'openarchaeologydata.metajnl.com',
        'archaeologydataservice.ac.uk',
        'www.scienceopen.com',
        'journals.publishing.umich.edu',
    ];
    for (const host of openHosts) {
        assert.equal(isOpenRepositoryHost(host), true, `Expected open repository host: ${host}`);
    }
});
