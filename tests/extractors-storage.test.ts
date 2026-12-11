import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { loadConfig } from '../src/config.js';
import { runPaperCrawl } from '../src/crawler/orchestrator.js';
import { downloadPdfDirectHttp, isValidPdfBuffer } from '../src/crawler/pdf-downloader.js';
import { DomainRateLimiter, parseRetryAfterMs } from '../src/crawler/rate-limiter.js';
import {
    extractStructuredHtmlArticle,
    renderArticleToMarkdown,
} from '../src/extractors/html-article.js';
import { formatBibtex, formatCslJson } from '../src/storage/exporters.js';
import { computeSha256, PaperRepository } from '../src/storage/repository.js';
import {
    searchLocalLibrary,
    summarizeLibrarySubjects,
    tokenizeQuery,
} from '../src/storage/search.js';

describe('PDF verification, HTML extraction, rate limiter, storage & exporters', () => {
    it('validates %PDF- magic bytes and rejects HTML paywalls disguised as PDFs', async () => {
        const fakeHtml = Buffer.from('<!DOCTYPE html><html><body>Please sign in</body></html>');
        assert.equal(isValidPdfBuffer(fakeHtml, 10), false);

        const validPdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(1200, 0x20)]);
        assert.equal(isValidPdfBuffer(validPdf), true);

        const tmpDir = mkdtempSync(join(tmpdir(), 'paper-pdf-test-'));
        try {
            const outPath = join(tmpDir, 'paper.pdf');
            const mockFetch: typeof fetch = async () =>
                new Response(validPdf, {
                    status: 200,
                    headers: { 'content-type': 'application/pdf' },
                });

            const res = await downloadPdfDirectHttp('https://example.org/oa.pdf', outPath, {
                fetchImpl: mockFetch,
            });
            assert.equal(res.method, 'direct_http');
            assert.equal(res.byteSize, validPdf.byteLength);
            assert.match(res.sha256, /^[a-f0-9]{64}$/);
        } finally {
            rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it('extracts structured HTML article sections, footnotes, and references into Markdown', () => {
        const html = `
        <html>
          <body>
            <article>
              <h1 class="article-title">Amarna Letters and Bronze Age Diplomacy</h1>
              <div class="abstract">A reassessment of royal gift exchange in the 14th century BCE.</div>
              <h2>1. Diplomatic Idiom</h2>
              <p>The Akkadian correspondence between Egypt and Mitanni invokes brotherhood.</p>
              <blockquote>May my brother send much gold.</blockquote>
              <div class="footnotes">
                <ol><li>EA 19, lines 12-18 (Moran 1992).</li></ol>
              </div>
              <div class="references">
                <ol><li>Moran, William L. 1992. The Amarna Letters. Baltimore: Johns Hopkins University Press.</li></ol>
              </div>
            </article>
          </body>
        </html>`;

        const structured = extractStructuredHtmlArticle(html);
        assert.ok(structured);
        assert.equal(structured.title, 'Amarna Letters and Bronze Age Diplomacy');
        assert.equal(structured.sections.length, 1);
        assert.equal(structured.footnotes.length, 1);
        assert.equal(structured.references.length, 1);

        const md = renderArticleToMarkdown(structured);
        assert.match(md, /# Amarna Letters and Bronze Age Diplomacy/);
        assert.match(md, /## 1\. Diplomatic Idiom/);
        assert.match(md, /## Footnotes/);
        assert.match(md, /## References/);
    });

    it('enforces per-domain rate limiting and trips circuit breaker after repeated blocks', async () => {
        const sleeps: number[] = [];
        const limiter = new DomainRateLimiter({
            defaultMinDelayMs: 1_000,
            jitterRatio: 0,
            maxBlocksBeforeTrip: 2,
            sleepImpl: async (ms) => {
                sleeps.push(ms);
            },
        });

        await limiter.acquire('cambridge.org', 1_000);
        await limiter.acquire('cambridge.org', 1_000);
        assert.ok(sleeps.length === 1 && sleeps[0]! >= 900);

        assert.equal(parseRetryAfterMs('30'), 30_000);
        assert.equal(limiter.recordBlock('jstor.org', '10'), false);
        assert.equal(limiter.recordBlock('jstor.org', '10'), true);
        assert.equal(limiter.isTripped('jstor.org'), true);
        await assert.rejects(() => limiter.acquire('jstor.org'), /Circuit breaker tripped/);
    });

    it('deduplicates papers in PaperRepository, plans dry-run crawls, and exports BibTeX + CSL-JSON', async () => {
        const tmpDir = mkdtempSync(join(tmpdir(), 'paper-repo-test-'));
        try {
            const config = loadConfig({
                rootDir: tmpDir,
                authMode: 'ezproxy',
                cuhkProxyPrefix: 'https://easyaccess.lib.cuhk.edu.hk/login?qurl=',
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

            const entry = repo.upsertMetadata({
                id: 'doi:10.1017/s0003598x24000123',
                doi: '10.1017/s0003598x24000123',
                title: 'Late Bronze Age Collapse Revisited',
                authors: [{ name: 'Eric H. Cline' }],
                year: 2024,
                venue: 'Antiquity',
                canonicalUrl: 'https://www.cambridge.org/core/journals/antiquity/article/lba',
                sourceDatabase: 'cambridge',
                keywords: ['Late Bronze Age', 'Mediterranean'],
                referencedDois: [],
                scrapedAt: new Date().toISOString(),
            });

            assert.equal(repo.hasPaper(entry.metadata.id), true);

            // Dry-run crawl verifies deduplication and CUHK proxy rewriting
            const { planned } = await runPaperCrawl(config, repo, {
                dryRun: true,
                targets: [
                    {
                        url: 'https://www.cambridge.org/core/journals/antiquity/article/lba',
                        doi: '10.1017/S0003598X24000123',
                    },
                    {
                        url: 'https://www.cambridge.org/core/journals/antiquity/article/lba?utm_source=dup',
                        doi: 'https://doi.org/10.1017/s0003598x24000123',
                    },
                    {
                        url: 'https://ehrafarchaeology.yale.edu/ehrafa/doc1',
                    },
                ],
            });

            assert.equal(planned.length, 2);
            assert.equal(planned[0]?.adapterId, 'cambridge');
            assert.equal(
                planned[0]?.outboundUrl,
                `https://easyaccess.lib.cuhk.edu.hk/login?qurl=${encodeURIComponent('https://www.cambridge.org/core/journals/antiquity/article/lba')}`,
            );
            assert.equal(planned[1]?.adapterId, 'yale');

            const bib = formatBibtex(repo.listEntries());
            assert.match(bib, /@article\{cline2024late,/);
            assert.match(bib, /doi = \{10\.1017\/s0003598x24000123\}/);

            const csl = JSON.parse(formatCslJson(repo.listEntries())) as Array<Record<string, unknown>>;
            assert.equal(csl.length, 1);
            assert.equal(csl[0]?.DOI, '10.1017/s0003598x24000123');
        } finally {
            rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it('searches downloaded local papers by keywords, subjects, diacritics, and full-text snippets', () => {
        const tmpDir = mkdtempSync(join(tmpdir(), 'paper-search-test-'));
        try {
            const dataDir = join(tmpDir, 'data');
            const papersDir = join(dataDir, 'papers');
            const catalogPath = join(dataDir, 'catalog.jsonl');
            const repo = new PaperRepository({ dataDir, papersDir, catalogPath });

            // 1. Downloaded philosophy paper with diacritics + PDF full text
            const philMeta = repo.upsertMetadata({
                id: 'doi:10.1007/s11245-012-9117-z',
                doi: '10.1007/s11245-012-9117-z',
                title: 'Politics and Practical Wisdom: Rethinking Aristotle’s Phronēsis',
                authors: [{ name: 'Sophia Chen' }],
                year: 2012,
                venue: 'Topoi',
                discipline: 'philosophy',
                canonicalUrl: 'https://link.springer.com/article/10.1007/s11245-012-9117-z',
                sourceDatabase: 'openalex',
                keywords: ['Aristotle', 'Virtue Ethics', 'Political Philosophy'],
                referencedDois: [],
                scrapedAt: new Date().toISOString(),
            }).metadata;

            const philPdfPath = join(repo.getPaperDir(philMeta), 'paper.pdf');
            const fakePdf = Buffer.from('%PDF-1.7 dummy');
            writeFileSync(philPdfPath, fakePdf);
            const philTextPath = repo.saveExtractedPdfText(
                philMeta,
                'In the Nicomachean Ethics, deliberative judgment (phronesis) guides civic deliberation in the polis.',
            );
            repo.recordArtifact(philMeta.id, {
                paperId: philMeta.id,
                format: 'pdf',
                filePath: philPdfPath,
                sha256: computeSha256(fakePdf),
                byteSize: fakePdf.byteLength,
                needsOcr: false,
                extractedTextPath: philTextPath,
                downloadedAt: new Date().toISOString(),
                authModeUsed: 'ezproxy',
            });

            // 2. Downloaded history paper
            const histMeta = repo.upsertMetadata({
                id: 'doi:10.15184/aqy.2023.187',
                doi: '10.15184/aqy.2023.187',
                title: 'Getting closer to the Late Bronze Age collapse in the Aegean',
                authors: [{ name: 'Eric H. Cline' }],
                year: 2023,
                venue: 'Antiquity',
                discipline: 'history',
                canonicalUrl: 'https://www.cambridge.org/core/journals/antiquity/article/1',
                sourceDatabase: 'openalex',
                keywords: ['Late Bronze Age', 'Eastern Mediterranean', 'Drought'],
                referencedDois: [],
                scrapedAt: new Date().toISOString(),
            }).metadata;

            const histPdfPath = join(repo.getPaperDir(histMeta), 'paper.pdf');
            writeFileSync(histPdfPath, fakePdf);
            repo.recordArtifact(histMeta.id, {
                paperId: histMeta.id,
                format: 'pdf',
                filePath: histPdfPath,
                sha256: computeSha256(fakePdf),
                byteSize: fakePdf.byteLength,
                needsOcr: false,
                downloadedAt: new Date().toISOString(),
                authModeUsed: 'open-access-only',
            });

            // 3. Metadata-only (not downloaded) philosophy paper
            repo.upsertMetadata({
                id: 'doi:10.5840/bpej20211228112',
                doi: '10.5840/bpej20211228112',
                title: 'Retrieving Aristotle’s Phronesis in Leadership',
                authors: [{ name: 'Mark Taylor' }],
                year: 2022,
                discipline: 'philosophy',
                canonicalUrl: 'https://www.pdcnet.org/bpej/1',
                sourceDatabase: 'openalex',
                keywords: ['Aristotle', 'Leadership'],
                referencedDois: [],
                scrapedAt: new Date().toISOString(),
            });

            const entries = repo.listEntries();
            const paths = { dataDir, papersDir };

            // Tokenization preserves quoted phrases and strips accents
            assert.deepEqual(tokenizeQuery('"Practical Wisdom" Phronēsis'), [
                'practical wisdom',
                'phronesis',
            ]);

            // Default search (downloadedOnly=true) finds only the downloaded philosophy paper
            // and matches accent-folded `phronesis` + fulltext term `nicomachean`
            const philHits = searchLocalLibrary(
                entries,
                { query: 'phronesis nicomachean', subjects: ['philosophy'] },
                paths,
            );
            assert.equal(philHits.length, 1);
            assert.equal(philHits[0]?.entry.metadata.id, 'doi:10.1007/s11245-012-9117-z');
            assert.ok(philHits[0]?.matchedFields.includes('fulltext.txt'));
            assert.ok(philHits[0]?.snippets.some((s) => s.source === 'fulltext.txt'));

            // Including non-downloaded catalog entries (--all) returns both philosophy papers
            const allPhilHits = searchLocalLibrary(
                entries,
                { query: 'phronesis', subjects: ['philosophy'], downloadedOnly: false },
                paths,
            );
            assert.equal(allPhilHits.length, 2);

            // Subject keyword search works on non-enum topics like "eastern mediterranean"
            const medHits = searchLocalLibrary(
                entries,
                { subjects: ['eastern mediterranean'] },
                paths,
            );
            assert.equal(medHits.length, 1);
            assert.equal(medHits[0]?.entry.metadata.id, 'doi:10.15184/aqy.2023.187');

            // Subject summary counts only downloaded papers by default
            const summary = summarizeLibrarySubjects(entries, paths, true);
            assert.equal(summary.totalPapers, 3);
            assert.equal(summary.downloadedPapers, 2);
            assert.equal(summary.disciplines.philosophy, 1);
            assert.equal(summary.disciplines.history, 1);
        } finally {
            rmSync(tmpDir, { recursive: true, force: true });
        }
    });
});
