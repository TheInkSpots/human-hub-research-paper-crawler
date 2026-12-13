import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { PaperMetadata } from '../src/schemas.js';
import { createWebServer } from '../src/server/app.js';
import { loadWebConfig } from '../src/server/config.js';
import { computeSha256, PaperRepository } from '../src/storage/repository.js';

function basicAuthHeader(user: string, pass: string): string {
    return `Basic ${Buffer.from(`${user}:${pass}`, 'utf8').toString('base64')}`;
}

function createFixtureDir(): {
    tmpDir: string;
    repo: PaperRepository;
    paper: PaperMetadata;
    pdfBytes: Buffer;
} {
    const tmpDir = mkdtempSync(join(tmpdir(), 'web-server-test-'));
    const dataDir = join(tmpDir, 'data');
    const papersDir = join(dataDir, 'papers');
    const catalogPath = join(dataDir, 'catalog.jsonl');

    const repo = new PaperRepository({ dataDir, papersDir, catalogPath });
    const paper: PaperMetadata = {
        id: 'doi:10.1017/s0003598x24000123',
        doi: '10.1017/s0003598x24000123',
        title: 'Phronēsis and Ancient Mediterranean Historiography',
        authors: [{ name: 'Jane Scholar' }],
        year: 2024,
        venue: 'Antiquity',
        publisher: 'Cambridge University Press',
        abstract: 'An examination of practical wisdom and Bronze Age trade networks.',
        keywords: ['phronesis', 'Bronze Age', 'historiography'],
        discipline: 'history',
        canonicalUrl: 'https://www.cambridge.org/core/article/123',
        sourceDatabase: 'openalex',
        citationCount: 42,
        referencedDois: [],
        scrapedAt: new Date().toISOString(),
    };
    repo.upsertMetadata(paper);

    const paperDir = repo.getPaperDir(paper);
    const pdfPath = join(paperDir, 'paper.pdf');
    const pdfBytes = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
    writeFileSync(pdfPath, pdfBytes);
    const txtPath = repo.saveExtractedPdfText(
        paper,
        'Aristotle discusses phronesis extensively in the Nicomachean Ethics alongside civic trade.',
    );

    repo.recordArtifact(paper.id, {
        paperId: paper.id,
        format: 'pdf',
        filePath: pdfPath,
        sha256: computeSha256(pdfBytes),
        byteSize: pdfBytes.byteLength,
        pageCount: 12,
        needsOcr: false,
        extractedTextPath: txtPath,
        downloadedAt: new Date().toISOString(),
        authModeUsed: 'ezproxy',
    });

    return { tmpDir, repo, paper, pdfBytes };
}

describe('Human Hub Web Server (Basic Auth, Library, Range PDF, Discovery, Jobs)', () => {
    it('enforces constant-time HTTP Basic Auth (admin:P@ssW0rd) and brute-force rate limit', async () => {
        const { tmpDir, repo } = createFixtureDir();
        try {
            const config = loadWebConfig({
                authEnabled: true,
                authUser: 'admin',
                authPass: 'P@ssW0rd',
                webDistDir: join(tmpDir, 'no-dist'),
                jobsFilePath: join(tmpDir, 'data', 'web-jobs.json'),
                app: {
                    rootDir: tmpDir,
                    dataDir: join(tmpDir, 'data'),
                    papersDir: join(tmpDir, 'data', 'papers'),
                    catalogPath: join(tmpDir, 'data', 'catalog.jsonl'),
                    exportsDir: join(tmpDir, 'data', 'exports'),
                    authStatePath: join(tmpDir, 'auth', 'missing.json'),
                },
            });

            const { app } = await createWebServer({
                config,
                repository: repo,
                watchCatalog: false,
                authRateLimitMax: 3,
            });

            try {
                // Missing auth -> 401 with WWW-Authenticate
                const unauth = await app.inject({ method: 'GET', url: '/api/system/health' });
                assert.equal(unauth.statusCode, 401);
                assert.match(
                    String(unauth.headers['www-authenticate'] ?? ''),
                    /Basic realm="Human Hub Research Library"/,
                );

                // Wrong password 3 times -> 401, 4th attempt -> 429
                for (let i = 0; i < 3; i++) {
                    const bad = await app.inject({
                        method: 'GET',
                        url: '/api/system/health',
                        headers: { authorization: basicAuthHeader('admin', 'wrong') },
                    });
                    assert.equal(bad.statusCode, 401);
                }
                const locked = await app.inject({
                    method: 'GET',
                    url: '/api/system/health',
                    headers: { authorization: basicAuthHeader('admin', 'P@ssW0rd') },
                });
                assert.equal(locked.statusCode, 429);

                // Different IP with valid credentials -> 200
                const ok = await app.inject({
                    method: 'GET',
                    url: '/api/system/health',
                    remoteAddress: '127.0.0.2',
                    headers: { authorization: basicAuthHeader('admin', 'P@ssW0rd') },
                });
                assert.equal(ok.statusCode, 200);
                const body = ok.json() as { ok: boolean; downloadedPdfs: number };
                assert.equal(body.ok, true);
                assert.equal(body.downloadedPdfs, 1);
            } finally {
                await app.close();
            }
        } finally {
            rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it('serves local library search, summary, HTTP 206 PDF Range streaming, metadata patch, and BibTeX', async () => {
        const { tmpDir, repo, paper, pdfBytes } = createFixtureDir();
        const auth = { authorization: basicAuthHeader('admin', 'P@ssW0rd') };

        try {
            const config = loadWebConfig({
                authEnabled: true,
                authUser: 'admin',
                authPass: 'P@ssW0rd',
                webDistDir: join(tmpDir, 'no-dist'),
                jobsFilePath: join(tmpDir, 'data', 'web-jobs.json'),
                app: {
                    rootDir: tmpDir,
                    dataDir: join(tmpDir, 'data'),
                    papersDir: join(tmpDir, 'data', 'papers'),
                    catalogPath: join(tmpDir, 'data', 'catalog.jsonl'),
                    exportsDir: join(tmpDir, 'data', 'exports'),
                    authStatePath: join(tmpDir, 'auth', 'missing.json'),
                },
            });

            const { app } = await createWebServer({
                config,
                repository: repo,
                watchCatalog: false,
            });

            try {
                // Full-text + diacritic search ("phronesis" matches "Phronēsis" + fulltext.txt)
                const searchRes = await app.inject({
                    method: 'GET',
                    url: '/api/library/search?q=Nicomachean%20phronesis',
                    headers: auth,
                });
                assert.equal(searchRes.statusCode, 200);
                const searchJson = searchRes.json() as {
                    total: number;
                    items: Array<{ id: string; matchedFields: string[]; snippets: unknown[] }>;
                };
                assert.equal(searchJson.total, 1);
                assert.equal(searchJson.items[0]?.id, paper.id);
                assert.ok(searchJson.items[0]?.matchedFields.includes('fulltext.txt'));

                // Summary endpoint
                const summaryRes = await app.inject({
                    method: 'GET',
                    url: '/api/library/summary',
                    headers: auth,
                });
                assert.equal(summaryRes.statusCode, 200);
                const summary = summaryRes.json() as { downloadedPdfs: number; disciplines: Record<string, number> };
                assert.equal(summary.downloadedPdfs, 1);
                assert.equal(summary.disciplines.history, 1);

                // Full PDF stream + ETag + HTTP 206 byte range
                const encodedId = encodeURIComponent(paper.id);
                const fullPdf = await app.inject({
                    method: 'GET',
                    url: `/api/papers/${encodedId}/pdf`,
                    headers: auth,
                });
                assert.equal(fullPdf.statusCode, 200);
                assert.equal(fullPdf.headers['content-type'], 'application/pdf');
                assert.equal(fullPdf.headers['accept-ranges'], 'bytes');
                assert.equal(fullPdf.rawPayload.equals(pdfBytes), true);

                const rangePdf = await app.inject({
                    method: 'GET',
                    url: `/api/papers/${encodedId}/pdf`,
                    headers: { ...auth, range: 'bytes=0-7' },
                });
                assert.equal(rangePdf.statusCode, 206);
                assert.equal(rangePdf.headers['content-range'], `bytes 0-7/${pdfBytes.byteLength}`);
                assert.equal(rangePdf.rawPayload.toString('utf8'), '%PDF-1.7');

                // Path traversal attempt -> 404
                const traversal = await app.inject({
                    method: 'GET',
                    url: `/api/papers/${encodeURIComponent('../../etc/passwd')}/pdf`,
                    headers: auth,
                });
                assert.equal(traversal.statusCode, 404);

                // Patch discipline & keywords
                const patchRes = await app.inject({
                    method: 'PATCH',
                    url: `/api/papers/${encodedId}`,
                    headers: auth,
                    payload: { discipline: 'philosophy', keywords: ['ethics', 'phronesis'] },
                });
                assert.equal(patchRes.statusCode, 200);
                assert.equal((patchRes.json() as { metadata: PaperMetadata }).metadata.discipline, 'philosophy');

                // BibTeX export
                const bibRes = await app.inject({
                    method: 'GET',
                    url: '/api/export/bibtex',
                    headers: auth,
                });
                assert.equal(bibRes.statusCode, 200);
                assert.match(bibRes.body, /@article\{scholar2024/);
            } finally {
                await app.close();
            }
        } finally {
            rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it('annotates remote discovery hits and routes OA (zero-login) vs CUHK-expired jobs cleanly', async () => {
        const { tmpDir, repo, paper } = createFixtureDir();
        const auth = { authorization: basicAuthHeader('admin', 'P@ssW0rd') };

        const oaRemotePaper: PaperMetadata = {
            id: 'doi:10.5281/zenodo.999999',
            doi: '10.5281/zenodo.999999',
            title: 'Open Access Zenodo Archaeology Dataset',
            authors: [{ name: 'Open Researcher' }],
            year: 2025,
            publisher: 'Zenodo',
            discipline: 'archaeology',
            canonicalUrl: 'https://zenodo.org/records/999999',
            oaPdfUrl: 'https://zenodo.org/api/records/999999/files/paper.pdf/content',
            sourceDatabase: 'zenodo',
            keywords: [],
            referencedDois: [],
            scrapedAt: new Date().toISOString(),
        };

        const paywalledRemotePaper: PaperMetadata = {
            id: 'doi:10.1093/pastj/paywall1',
            doi: '10.1093/pastj/paywall1',
            title: 'Paywalled Oxford History Article',
            authors: [{ name: 'Oxford Historian' }],
            year: 2023,
            publisher: 'Oxford University Press',
            discipline: 'history',
            canonicalUrl: 'https://academic.oup.com/past/article/1',
            sourceDatabase: 'openalex',
            keywords: [],
            referencedDois: [],
            scrapedAt: new Date().toISOString(),
        };

        const crawlModesSeen: string[] = [];

        try {
            const config = loadWebConfig({
                authEnabled: true,
                authUser: 'admin',
                authPass: 'P@ssW0rd',
                webDistDir: join(tmpDir, 'no-dist'),
                jobsFilePath: join(tmpDir, 'data', 'web-jobs.json'),
                app: {
                    rootDir: tmpDir,
                    dataDir: join(tmpDir, 'data'),
                    papersDir: join(tmpDir, 'data', 'papers'),
                    catalogPath: join(tmpDir, 'data', 'catalog.jsonl'),
                    exportsDir: join(tmpDir, 'data', 'exports'),
                    authStatePath: join(tmpDir, 'auth', 'missing.json'),
                },
            });

            const { app, jobManager } = await createWebServer({
                config,
                repository: repo,
                watchCatalog: false,
                discoveryDeps: {
                    searchOpenAlexFn: async () => [paper, oaRemotePaper, paywalledRemotePaper],
                },
                jobDeps: {
                    lookupUnpaywallFn: async () => null,
                    sleepFn: async () => true,
                    crawlPaperFn: async (cfg) => {
                        crawlModesSeen.push(cfg.authMode);
                        return {
                            planned: [],
                            stats: {
                                processed: 1,
                                pdfsDownloaded: 1,
                                htmlSaved: 0,
                                skippedExisting: 0,
                                paywalled: 0,
                                errors: 0,
                                authExpired: false,
                            },
                        };
                    },
                },
            });

            try {
                // Discover returns annotated candidates
                const discRes = await app.inject({
                    method: 'GET',
                    url: '/api/discover?q=archaeology&mode=all',
                    headers: auth,
                });
                assert.equal(discRes.statusCode, 200);
                const disc = discRes.json() as {
                    candidates: Array<{
                        paper: PaperMetadata;
                        localStatus: string;
                        accessStrategy: string;
                        canDownloadNow: boolean;
                        blockedReason?: string;
                    }>;
                };
                assert.equal(disc.candidates.length, 3);
                assert.equal(disc.candidates[0]?.localStatus, 'downloaded_pdf');
                assert.equal(disc.candidates[1]?.accessStrategy, 'open_access');
                assert.equal(disc.candidates[1]?.canDownloadNow, true);
                assert.equal(disc.candidates[2]?.accessStrategy, 'cuhk_institutional');
                assert.equal(disc.candidates[2]?.canDownloadNow, false);
                assert.equal(disc.candidates[2]?.blockedReason, 'cuhk_not_configured');

                // Enqueue OA paper -> completes via open-access-only with zero CUHK login
                const oaJobRes = await app.inject({
                    method: 'POST',
                    url: '/api/jobs/download',
                    headers: auth,
                    payload: { targets: [{ paper: oaRemotePaper }], authPreference: 'auto' },
                });
                assert.equal(oaJobRes.statusCode, 202);
                const oaJobId = (oaJobRes.json() as { job: { id: string } }).job.id;

                // Wait briefly for FIFO worker
                for (let i = 0; i < 30; i++) {
                    const j = jobManager.getJob(oaJobId);
                    if (j && j.status === 'completed') break;
                    await new Promise((r) => setTimeout(r, 20));
                }
                assert.equal(jobManager.getJob(oaJobId)?.status, 'completed');
                assert.equal(crawlModesSeen[0], 'open-access-only');

                // Enqueue paywalled paper with missing CUHK auth -> halts cleanly with auth_expired
                const pwJobRes = await app.inject({
                    method: 'POST',
                    url: '/api/jobs/download',
                    headers: auth,
                    payload: { targets: [{ paper: paywalledRemotePaper }], authPreference: 'auto' },
                });
                assert.equal(pwJobRes.statusCode, 202);
                const pwJobId = (pwJobRes.json() as { job: { id: string } }).job.id;

                for (let i = 0; i < 30; i++) {
                    const j = jobManager.getJob(pwJobId);
                    if (j && j.status === 'auth_expired') break;
                    await new Promise((r) => setTimeout(r, 20));
                }
                assert.equal(jobManager.getJob(pwJobId)?.status, 'auth_expired');
            } finally {
                await app.close();
            }
        } finally {
            rmSync(tmpDir, { recursive: true, force: true });
        }
    });
});
