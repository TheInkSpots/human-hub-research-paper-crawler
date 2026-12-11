import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { loadConfig } from '../src/config.js';
import {
    computePacedDelayMs,
    estimatePacedSchedule,
    formatDuration,
    parseIntervalMinutes,
    runPacedDownload,
} from '../src/crawler/paced-downloader.js';
import { searchCrossref } from '../src/discovery/crossref.js';
import {
    resolveOpenAlexPublishers,
    searchOpenAlex,
} from '../src/discovery/openalex.js';
import { SearchQuerySchema, type PaperMetadata } from '../src/schemas.js';
import { computeSha256, PaperRepository } from '../src/storage/repository.js';

describe('OpenAlex publisher & discipline filtering + paced download scheduler', () => {
    it('resolves publisher presets and builds OpenAlex publisher_lineage + concept filters', async () => {
        const resolved = await resolveOpenAlexPublishers(['cambridge', 'oxford', 'springer']);
        assert.ok(resolved.openalexIds.includes('P4310311721'));
        assert.ok(resolved.openalexIds.includes('P4310311648'));
        assert.ok(resolved.openalexIds.includes('P4310319900'));

        let capturedUrl = '';
        const mockFetch = (async (input: string | URL) => {
            capturedUrl = input.toString();
            return new Response(
                JSON.stringify({
                    meta: { count: 1, per_page: 10, page: 1 },
                    results: [
                        {
                            id: 'https://openalex.org/W999',
                            doi: 'https://doi.org/10.1017/s0003598x24000123',
                            title: 'Bronze Age Maritime Trade',
                            publication_year: 2024,
                            primary_location: {
                                landing_page_url: 'https://www.cambridge.org/core/article/1',
                                source: {
                                    display_name: 'Antiquity',
                                    host_organization_name: 'Cambridge University Press',
                                },
                            },
                        },
                    ],
                }),
                { status: 200, headers: { 'content-type': 'application/json' } },
            );
        }) as typeof fetch;

        const query = SearchQuerySchema.parse({
            discipline: 'archaeology',
            disciplines: ['archaeology', 'history'],
            publishers: ['cambridge', 'oxford'],
            terms: ['Bronze Age', 'trade'],
            maxResults: 5,
        });

        const papers = await searchOpenAlex(query, {
            fetchImpl: mockFetch,
            apiKey: 'test-oa-key',
        });
        assert.equal(papers.length, 1);
        assert.equal(papers[0]?.publisher, 'Cambridge University Press');

        const parsed = new URL(capturedUrl);
        const filter = parsed.searchParams.get('filter') ?? '';
        assert.equal(parsed.searchParams.get('api_key'), 'test-oa-key');
        assert.match(filter, /concepts\.id:C166957645\|C95457728/);
        assert.match(filter, /primary_location\.source\.publisher_lineage:P4310311721\|P4310311648/);
    });

    it('falls back seamlessly from OpenAlex 429 to Crossref Works API with member filters and citation sorting', async () => {
        const calls: string[] = [];
        const notices: string[] = [];

        const mockFetch = (async (input: string | URL) => {
            const urlStr = input.toString();
            calls.push(urlStr);

            if (urlStr.startsWith('https://api.openalex.org/works')) {
                return new Response(
                    JSON.stringify({
                        error: 'Rate limited',
                        message: 'Anonymous search is temporarily rate-limited',
                    }),
                    { status: 429, statusText: 'Too Many Requests' },
                );
            }

            if (urlStr.startsWith('https://api.crossref.org/works')) {
                return new Response(
                    JSON.stringify({
                        message: {
                            items: [
                                {
                                    DOI: '10.1093/pastj/gtw001',
                                    URL: 'https://academic.oup.com/past/article/1',
                                    title: ['Lower Cited Historiography Essay'],
                                    publisher: 'Oxford University Press (OUP)',
                                    'container-title': ['Past & Present'],
                                    issued: { 'date-parts': [[2019, 5, 1]] },
                                    'is-referenced-by-count': 12,
                                },
                                {
                                    DOI: '10.1017/s0010417519000021',
                                    URL: 'https://www.cambridge.org/core/article/2',
                                    title: ['Landmark Comparative Historiography Paper'],
                                    publisher: 'Cambridge University Press (CUP)',
                                    'container-title': ['Comparative Studies in Society and History'],
                                    issued: { 'date-parts': [[2018]] },
                                    'is-referenced-by-count': 245,
                                },
                            ],
                        },
                    }),
                    { status: 200, headers: { 'content-type': 'application/json' } },
                );
            }

            return new Response('Not Found', { status: 404 });
        }) as typeof fetch;

        const query = SearchQuerySchema.parse({
            discipline: 'history',
            disciplines: ['history', 'archaeology'],
            publishers: ['cambridge', 'oxford', 'muse'],
            terms: ['historiography'],
            sort: 'citations',
            yearFrom: 2010,
            maxResults: 2,
        });

        const papers = await searchOpenAlex(query, {
            contactEmail: 'researcher@cuhk.edu.hk',
            fetchImpl: mockFetch,
            retryDelayMs: 0,
            onNotice: (msg) => notices.push(msg),
        });

        assert.equal(calls.length, 2);
        assert.ok(calls[0]?.startsWith('https://api.openalex.org/works'));
        assert.ok(calls[1]?.startsWith('https://api.crossref.org/works'));
        assert.equal(notices.length, 1);
        assert.match(notices[0] ?? '', /429/);

        const crossrefUrl = new URL(calls[1]!);
        assert.equal(crossrefUrl.searchParams.get('mailto'), 'researcher@cuhk.edu.hk');
        const filter = crossrefUrl.searchParams.get('filter') ?? '';
        assert.match(filter, /type:journal-article/);
        assert.match(filter, /member:56/);
        assert.match(filter, /member:286/);
        assert.match(filter, /member:147/);
        assert.match(filter, /from-pub-date:2010-01-01/);

        // Sorted by citation count descending
        assert.equal(papers.length, 2);
        assert.equal(papers[0]?.sourceDatabase, 'crossref');
        assert.equal(papers[0]?.citationCount, 245);
        assert.equal(papers[0]?.title, 'Landmark Comparative Historiography Paper');
        assert.equal(papers[1]?.citationCount, 12);

        // Also test direct searchCrossref helper
        const direct = await searchCrossref(query, {
            contactEmail: 'researcher@cuhk.edu.hk',
            fetchImpl: mockFetch,
        });
        assert.equal(direct[0]?.citationCount, 245);
    });

    it('parses 1, 5, 10 minute intervals, applies +/-15% jitter, and formats timing estimates', () => {
        assert.equal(parseIntervalMinutes('1'), 1);
        assert.equal(parseIntervalMinutes('5m'), 5);
        assert.equal(parseIntervalMinutes('10min'), 10);
        assert.throws(() => parseIntervalMinutes('0'), /Invalid interval/);
        assert.throws(() => parseIntervalMinutes('-5'), /Invalid interval/);

        // Fixed mode (no jitter)
        assert.equal(computePacedDelayMs(5, { jitter: false }), 300_000);
        // Jitter bounds: 5 min * [0.85, 1.15] = [255_000, 345_000]
        assert.equal(computePacedDelayMs(5, { jitter: true, randomFn: () => 0 }), 255_000);
        assert.equal(computePacedDelayMs(5, { jitter: true, randomFn: () => 1 }), 345_000);

        assert.equal(formatDuration(850), '850ms');
        assert.equal(formatDuration(4_200), '4.2s');
        assert.equal(formatDuration(305_000), '5m 05s');
        assert.equal(formatDuration(3_725_000), '1h 02m 05s');

        const est = estimatePacedSchedule(4, 10, true, 10_000);
        assert.equal(est.paperCount, 4);
        // 3 waits * 10m = 30m + 4 * 10s = 30m 40s
        assert.equal(est.expectedTotalMs, 30 * 60_000 + 40_000);
        assert.match(est.formattedRange, /26m 10s – 35m 10s/);
    });

    it('paces downloads with per-paper timing, skips already-downloaded PDFs, and handles auth expiry & cancellation', async () => {
        const tmpDir = mkdtempSync(join(tmpdir(), 'paced-dl-test-'));
        try {
            const config = loadConfig({
                rootDir: tmpDir,
                authMode: 'ezproxy',
                dataDir: join(tmpDir, 'data'),
                papersDir: join(tmpDir, 'data', 'papers'),
                catalogPath: join(tmpDir, 'data', 'catalog.jsonl'),
                exportsDir: join(tmpDir, 'data', 'exports'),
            });
            const repo = new PaperRepository({
                dataDir: config.dataDir,
                papersDir: config.papersDir,
                catalogPath: config.catalogPath,
            });

            // Pre-populate 1 already-downloaded paper so it gets skipped cleanly
            const alreadyDone: PaperMetadata = {
                id: 'doi:10.1017/already.done',
                doi: '10.1017/already.done',
                title: 'Already Downloaded Paper',
                authors: [],
                year: 2023,
                publisher: 'Cambridge University Press',
                discipline: 'history',
                canonicalUrl: 'https://www.cambridge.org/core/already',
                sourceDatabase: 'openalex',
                keywords: [],
                referencedDois: [],
                scrapedAt: new Date().toISOString(),
            };
            repo.upsertMetadata(alreadyDone);
            const pdfPath = join(repo.getPaperDir(alreadyDone), 'paper.pdf');
            const fakePdf = Buffer.from('%PDF-1.7 test');
            writeFileSync(pdfPath, fakePdf);
            repo.recordArtifact(alreadyDone.id, {
                paperId: alreadyDone.id,
                format: 'pdf',
                filePath: pdfPath,
                sha256: computeSha256(fakePdf),
                byteSize: fakePdf.byteLength,
                needsOcr: false,
                downloadedAt: new Date().toISOString(),
                authModeUsed: 'ezproxy',
            });

            const paperA: PaperMetadata = {
                ...alreadyDone,
                id: 'doi:10.1017/paper.a',
                doi: '10.1017/paper.a',
                title: 'Paper A',
                canonicalUrl: 'https://www.cambridge.org/core/a',
            };
            const paperB: PaperMetadata = {
                ...alreadyDone,
                id: 'doi:10.1017/paper.b',
                doi: '10.1017/paper.b',
                title: 'Paper B',
                canonicalUrl: 'https://www.cambridge.org/core/b',
            };

            // Simulated virtual clock
            let clock = 1_700_000_000_000;
            const sleepCalls: number[] = [];

            const report = await runPacedDownload(config, repo, {
                publishers: ['cambridge'],
                disciplines: ['history'],
                keywords: ['bronze age'],
                limit: 2,
                intervalMinutes: 5,
                jitter: false,
                enrichUnpaywall: false,
                nowFn: () => clock,
                onProgress: () => {},
                searchFn: async () => [alreadyDone, paperA, paperB],
                crawlPaperFn: async (_cfg, _repo, opts) => {
                    if (opts.dryRun) {
                        return {
                            planned: [
                                {
                                    paperId: opts.targets[0]!.doi
                                        ? `doi:${opts.targets[0]!.doi}`
                                        : 'url:x',
                                    canonicalUrl: opts.targets[0]!.url,
                                    outboundUrl: opts.targets[0]!.url,
                                    adapterId: 'cambridge',
                                    tier: 'tier3_playwright',
                                },
                            ],
                            stats: {
                                processed: 0,
                                pdfsDownloaded: 0,
                                htmlSaved: 0,
                                skippedExisting: 0,
                                paywalled: 0,
                                errors: 0,
                                authExpired: false,
                            },
                        };
                    }
                    // Simulate 3s active download per paper
                    clock += 3_000;
                    return {
                        planned: [],
                        stats: {
                            processed: 1,
                            pdfsDownloaded: 1,
                            htmlSaved: 1,
                            skippedExisting: 0,
                            paywalled: 0,
                            errors: 0,
                            authExpired: false,
                        },
                    };
                },
                sleepFn: async (ms) => {
                    sleepCalls.push(ms);
                    clock += ms;
                    return true;
                },
            });

            assert.equal(report.discoveredCount, 3);
            assert.equal(report.skippedAlreadyDownloaded, 1);
            assert.equal(report.queuedCount, 2);
            assert.equal(report.pdfsDownloaded, 2);
            assert.equal(sleepCalls.length, 1);
            assert.equal(sleepCalls[0], 300_000); // 5 minutes between paper A and paper B
            assert.equal(report.activeDownloadMs, 6_000);
            assert.equal(report.totalWaitMs, 300_000);
            assert.equal(report.totalDurationMs, 306_000);
            assert.equal(report.avgPerPaperMs, 3_000);
            assert.equal(report.perPaperTimings.length, 2);
            assert.equal(report.perPaperTimings[0]?.status, 'pdf_saved');

            // Verify immediate stop on AbortSignal during wait
            const ac = new AbortController();
            const cancelReport = await runPacedDownload(config, repo, {
                publishers: ['cambridge'],
                disciplines: ['history'],
                keywords: ['bronze age'],
                limit: 2,
                intervalMinutes: 10,
                jitter: false,
                enrichUnpaywall: false,
                signal: ac.signal,
                onProgress: () => {},
                searchFn: async () => [paperA, paperB],
                crawlPaperFn: async (_cfg, _repo, opts) => ({
                    planned: [],
                    stats: {
                        processed: opts.dryRun ? 0 : 1,
                        pdfsDownloaded: opts.dryRun ? 0 : 1,
                        htmlSaved: 0,
                        skippedExisting: 0,
                        paywalled: 0,
                        errors: 0,
                        authExpired: false,
                    },
                }),
                sleepFn: async () => {
                    ac.abort();
                    return false;
                },
            });
            assert.equal(cancelReport.cancelled, true);
            assert.equal(cancelReport.pdfsDownloaded, 1);
        } finally {
            rmSync(tmpDir, { recursive: true, force: true });
        }
    });
});
