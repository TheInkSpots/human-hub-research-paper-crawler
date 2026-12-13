import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { isAuthenticatedCuhkProxyUrl } from '../src/auth/bootstrap.js';
import type { PaperMetadata } from '../src/schemas.js';
import { createWebServer } from '../src/server/app.js';
import { loadWebConfig } from '../src/server/config.js';
import { SqliteMetadataStore } from '../src/storage/db/sqlite-store.js';
import { computeSha256, PaperRepository } from '../src/storage/repository.js';

function basicAuthHeader(user: string, pass: string): string {
    return `Basic ${Buffer.from(`${user}:${pass}`, 'utf8').toString('base64')}`;
}

function buildMultipartBody(
    parts: Array<
        | { name: string; value: string }
        | { name: string; filename: string; contentType: string; data: Buffer }
    >,
): { boundary: string; payload: Buffer } {
    const boundary = '----HumanHubV2TestBoundary7d9e';
    const chunks: Buffer[] = [];
    for (const part of parts) {
        chunks.push(Buffer.from(`--${boundary}\r\n`));
        if ('value' in part) {
            chunks.push(
                Buffer.from(
                    `Content-Disposition: form-data; name="${part.name}"\r\n\r\n${part.value}\r\n`,
                ),
            );
        } else {
            chunks.push(
                Buffer.from(
                    `Content-Disposition: form-data; name="${part.name}"; filename="${part.filename}"\r\nContent-Type: ${part.contentType}\r\n\r\n`,
                ),
            );
            chunks.push(part.data);
            chunks.push(Buffer.from('\r\n'));
        }
    }
    chunks.push(Buffer.from(`--${boundary}--\r\n`));
    return { boundary, payload: Buffer.concat(chunks) };
}

function makeTestConfig(tmpDir: string) {
    return loadWebConfig({
        authEnabled: true,
        authUser: 'admin',
        authPass: 'P@ssW0rd',
        webDistDir: join(tmpDir, 'no-dist'),
        jobsFilePath: join(tmpDir, 'data', 'web-jobs.json'),
        sqliteDbPath: join(tmpDir, 'data', 'library.db'),
        storageDbDriver: 'sqlite',
        storageObjectDriver: 'local',
        app: {
            rootDir: tmpDir,
            dataDir: join(tmpDir, 'data'),
            papersDir: join(tmpDir, 'data', 'papers'),
            catalogPath: join(tmpDir, 'data', 'catalog.jsonl'),
            exportsDir: join(tmpDir, 'data', 'exports'),
            authStatePath: join(tmpDir, 'auth', 'missing.json'),
        },
    });
}

describe('Version 2 Features — SQLite FTS5, Facet Search, PDF Upload & Health Probe', () => {
    it('indexes catalog papers into SQLite + FTS5 with diacritic folding, BM25 ranking, and facet-only queries', () => {
        const tmpDir = mkdtempSync(join(tmpdir(), 'v2-sqlite-test-'));
        try {
            const dbPath = join(tmpDir, 'library.db');
            const store = new SqliteMetadataStore(dbPath);
            try {
                const p1: PaperMetadata = {
                    id: 'doi:10.1093/mind/1',
                    doi: '10.1093/mind/1',
                    title: 'Phronēsis and Civic Virtue in Aristotle',
                    authors: [{ name: 'Martha Nussbaum' }],
                    year: 2021,
                    venue: 'Mind',
                    publisher: 'Oxford University Press',
                    abstract: 'Explores practical wisdom in classical ethics.',
                    keywords: ['Aristotle', 'virtue'],
                    discipline: 'philosophy',
                    canonicalUrl: 'https://academic.oup.com/mind/1',
                    sourceDatabase: 'openalex',
                    citationCount: 150,
                    referencedDois: [],
                    scrapedAt: new Date().toISOString(),
                };
                const p2: PaperMetadata = {
                    id: 'doi:10.1017/ant/2',
                    doi: '10.1017/ant/2',
                    title: 'Bronze Age Pottery Stratigraphy in Anatolia',
                    authors: [{ name: 'Ian Hodder' }],
                    year: 2019,
                    venue: 'Antiquity',
                    publisher: 'Cambridge University Press',
                    abstract: 'Excavation notes from Çatalhöyük.',
                    keywords: ['Anatolia', 'pottery'],
                    discipline: 'archaeology',
                    canonicalUrl: 'https://www.cambridge.org/core/ant/2',
                    sourceDatabase: 'openalex',
                    citationCount: 80,
                    referencedDois: [],
                    scrapedAt: new Date().toISOString(),
                };

                store.upsertPaper({
                    metadata: p1,
                    artifacts: [
                        {
                            paperId: p1.id,
                            format: 'pdf',
                            filePath: 'philosophy/p1.pdf',
                            sha256: 'a'.repeat(64),
                            byteSize: 12000,
                            pageCount: 18,
                            needsOcr: false,
                            downloadedAt: new Date().toISOString(),
                            authModeUsed: 'open-access-only',
                        },
                    ],
                    fulltext: 'Nicomachean Ethics Book VI details phronesis.',
                });
                store.upsertPaper({
                    metadata: p2,
                    artifacts: [
                        {
                            paperId: p2.id,
                            format: 'pdf',
                            filePath: 'archaeology/p2.pdf',
                            sha256: 'b'.repeat(64),
                            byteSize: 9000,
                            pageCount: 10,
                            needsOcr: false,
                            downloadedAt: new Date().toISOString(),
                            authModeUsed: 'open-access-only',
                        },
                    ],
                    isUserUploaded: true,
                    fulltext: 'Ceramic assemblages in central Turkey.',
                });

                // 1. Diacritic-insensitive FTS5 search ("phronesis" matches "Phronēsis")
                const ftsRes = store.queryPapers({ query: 'phronesis', downloadedOnly: true });
                assert.equal(ftsRes.total, 1);
                assert.equal(ftsRes.items[0]!.entry.metadata.id, p1.id);
                assert.ok(ftsRes.items[0]!.matchedFields?.includes('title'));

                // 2. Keyword-less author facet query
                const authorRes = store.queryPapers({ author: 'Hodder', downloadedOnly: true });
                assert.equal(authorRes.total, 1);
                assert.equal(authorRes.items[0]!.entry.metadata.id, p2.id);

                // 3. Keyword-less publisher + year range facet query
                const pubYearRes = store.queryPapers({
                    publishers: ['Oxford'],
                    yearFrom: 2020,
                    yearTo: 2025,
                    downloadedOnly: true,
                });
                assert.equal(pubYearRes.total, 1);
                assert.equal(pubYearRes.items[0]!.entry.metadata.id, p1.id);

                // 4. Uploaded-only filter
                const uploadedRes = store.queryPapers({ uploadedOnly: true, downloadedOnly: true });
                assert.equal(uploadedRes.total, 1);
                assert.equal(uploadedRes.items[0]!.entry.metadata.id, p2.id);
                assert.equal(uploadedRes.items[0]!.isUserUploaded, true);

                // 5. SHA-256 and DOI duplicate detection
                const dupSha = store.findBySha256('a'.repeat(64));
                assert.equal(dupSha?.paperId, p1.id);
                const dupDoi = store.findByDoi('10.1017/ANT/2');
                assert.equal(dupDoi?.entry.metadata.id, p2.id);

                // 6. Summary aggregation
                const summary = store.getSummary(true);
                assert.equal(summary.downloadedPdfs, 2);
                assert.equal(summary.disciplines.philosophy, 1);
                assert.equal(summary.disciplines.archaeology, 1);
                assert.equal(summary.totalStorageBytes, 21000);
            } finally {
                store.close();
            }
        } finally {
            rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it('exposes unauthenticated /api/health while keeping /api/library protected by Basic Auth', async () => {
        const tmpDir = mkdtempSync(join(tmpdir(), 'v2-health-test-'));
        try {
            const config = makeTestConfig(tmpDir);
            const repo = new PaperRepository({
                dataDir: config.app.dataDir,
                papersDir: config.app.papersDir,
                catalogPath: config.app.catalogPath,
            });
            const { app } = await createWebServer({
                config,
                repository: repo,
                watchCatalog: false,
            });
            try {
                const healthRes = await app.inject({ method: 'GET', url: '/api/health' });
                assert.equal(healthRes.statusCode, 200);
                const healthJson = healthRes.json() as {
                    ok: boolean;
                    db: string;
                    storage: string;
                };
                assert.equal(healthJson.ok, true);
                assert.equal(healthJson.db, 'sqlite');
                assert.equal(healthJson.storage, 'local');

                const libUnauth = await app.inject({ method: 'GET', url: '/api/library' });
                assert.equal(libUnauth.statusCode, 401);
            } finally {
                await app.close();
            }
        } finally {
            rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it('validates keyword-less /api/discover requires at least one facet when q is empty', async () => {
        const tmpDir = mkdtempSync(join(tmpdir(), 'v2-discover-test-'));
        try {
            const config = makeTestConfig(tmpDir);
            const repo = new PaperRepository({
                dataDir: config.app.dataDir,
                papersDir: config.app.papersDir,
                catalogPath: config.app.catalogPath,
            });
            const { app } = await createWebServer({
                config,
                repository: repo,
                watchCatalog: false,
            });
            try {
                const auth = { authorization: basicAuthHeader('admin', 'P@ssW0rd') };

                // Empty q + no facets -> 400
                const badRes = await app.inject({
                    method: 'GET',
                    url: '/api/discover?mode=all',
                    headers: auth,
                });
                assert.equal(badRes.statusCode, 400);
                assert.match(badRes.body, /at least one filter/i);
            } finally {
                await app.close();
            }
        } finally {
            rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it('supports PDF upload inspect, commit, instant FTS5 search, Range streaming, and rejects invalid/duplicate PDFs', async () => {
        const tmpDir = mkdtempSync(join(tmpdir(), 'v2-upload-test-'));
        try {
            const config = makeTestConfig(tmpDir);
            const repo = new PaperRepository({
                dataDir: config.app.dataDir,
                papersDir: config.app.papersDir,
                catalogPath: config.app.catalogPath,
            });
            const { app } = await createWebServer({
                config,
                repository: repo,
                watchCatalog: false,
            });
            try {
                const auth = { authorization: basicAuthHeader('admin', 'P@ssW0rd') };
                const pdfBytes = Buffer.from(
                    '%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n',
                );
                const notPdfBytes = Buffer.from('<html>Not a PDF file</html>');

                // 1. Non-PDF rejected on /inspect (400)
                const badInspect = buildMultipartBody([
                    {
                        name: 'file',
                        filename: 'fake.pdf',
                        contentType: 'application/pdf',
                        data: notPdfBytes,
                    },
                ]);
                const badInspectRes = await app.inject({
                    method: 'POST',
                    url: '/api/papers/upload/inspect',
                    headers: {
                        ...auth,
                        'content-type': `multipart/form-data; boundary=${badInspect.boundary}`,
                    },
                    payload: badInspect.payload,
                });
                assert.equal(badInspectRes.statusCode, 400);

                // 2. Valid PDF inspect returns sha256 + byteSize + no duplicate
                const goodInspect = buildMultipartBody([
                    {
                        name: 'file',
                        filename: 'stoic-ethics-2024.pdf',
                        contentType: 'application/pdf',
                        data: pdfBytes,
                    },
                ]);
                const inspectRes = await app.inject({
                    method: 'POST',
                    url: '/api/papers/upload/inspect',
                    headers: {
                        ...auth,
                        'content-type': `multipart/form-data; boundary=${goodInspect.boundary}`,
                    },
                    payload: goodInspect.payload,
                });
                assert.equal(inspectRes.statusCode, 200);
                const inspectJson = inspectRes.json() as {
                    sha256: string;
                    byteSize: number;
                    duplicateOf: unknown;
                };
                assert.equal(inspectJson.sha256, computeSha256(pdfBytes));
                assert.equal(inspectJson.byteSize, pdfBytes.byteLength);
                assert.equal(inspectJson.duplicateOf, null);

                // 3. Commit upload with rich metadata -> 201 Created
                const uploadForm = buildMultipartBody([
                    {
                        name: 'metadata',
                        value: JSON.stringify({
                            title: 'Stoic Cosmopolitanism and Ancient Law',
                            authors: [{ name: 'Malcolm Schofield' }],
                            year: 2023,
                            discipline: 'philosophy',
                            publisher: 'Cambridge University Press',
                            venue: 'Phronesis',
                            abstract: 'Examines Stoic political thought and natural law.',
                            keywords: ['Stoicism', 'cosmopolitanism'],
                        }),
                    },
                    {
                        name: 'file',
                        filename: 'stoic-ethics-2024.pdf',
                        contentType: 'application/pdf',
                        data: pdfBytes,
                    },
                ]);
                const uploadRes = await app.inject({
                    method: 'POST',
                    url: '/api/papers/upload',
                    headers: {
                        ...auth,
                        'content-type': `multipart/form-data; boundary=${uploadForm.boundary}`,
                    },
                    payload: uploadForm.payload,
                });
                assert.equal(uploadRes.statusCode, 201);
                const uploaded = uploadRes.json() as {
                    paper: { id: string; isUserUploaded: boolean; localStatus: string };
                    sha256: string;
                };
                assert.equal(uploaded.paper.isUserUploaded, true);
                assert.equal(uploaded.paper.localStatus, 'downloaded_pdf');
                assert.equal(uploaded.sha256, computeSha256(pdfBytes));

                // 4. Immediately searchable via FTS5 & keyword-less facet filter
                const searchRes = await app.inject({
                    method: 'GET',
                    url: '/api/library/search?q=cosmopolitanism',
                    headers: auth,
                });
                assert.equal(searchRes.statusCode, 200);
                const searchJson = searchRes.json() as {
                    total: number;
                    items: Array<{ id: string }>;
                };
                assert.equal(searchJson.total, 1);
                assert.equal(searchJson.items[0]!.id, uploaded.paper.id);

                const facetRes = await app.inject({
                    method: 'GET',
                    url: '/api/library?uploadedOnly=true&author=Schofield&publishers=Cambridge',
                    headers: auth,
                });
                assert.equal(facetRes.statusCode, 200);
                const facetJson = facetRes.json() as {
                    total: number;
                    items: Array<{ id: string }>;
                };
                assert.equal(facetJson.total, 1);
                assert.equal(facetJson.items[0]!.id, uploaded.paper.id);

                // 5. PDF byte-range streaming via ObjectStorage works (206 Partial Content)
                const rangeRes = await app.inject({
                    method: 'GET',
                    url: `/api/papers/${encodeURIComponent(uploaded.paper.id)}/pdf`,
                    headers: { ...auth, range: 'bytes=0-7' },
                });
                assert.equal(rangeRes.statusCode, 206);
                assert.equal(rangeRes.body, '%PDF-1.7');

                // 6. Duplicate SHA-256 upload rejected with 409 Conflict
                const dupRes = await app.inject({
                    method: 'POST',
                    url: '/api/papers/upload',
                    headers: {
                        ...auth,
                        'content-type': `multipart/form-data; boundary=${uploadForm.boundary}`,
                    },
                    payload: uploadForm.payload,
                });
                assert.equal(dupRes.statusCode, 409);
                const dupJson = dupRes.json() as { existingPaperId: string };
                assert.equal(dupJson.existingPaperId, uploaded.paper.id);
            } finally {
                await app.close();
            }
        } finally {
            rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it('supports CUHK EZproxy login bootstrap, deduplication, status auto-refresh, and non-localhost fallback', async () => {
        // 1. Post-2FA proxied URL matcher rejects intermediate login/MFA pages and accepts proxied hosts
        assert.equal(isAuthenticatedCuhkProxyUrl('about:blank'), false);
        assert.equal(
            isAuthenticatedCuhkProxyUrl(
                'https://easyaccess1.lib.cuhk.edu.hk/login?qurl=https%3A%2F%2Fwww.cambridge.org%2Fcore',
            ),
            false,
        );
        assert.equal(isAuthenticatedCuhkProxyUrl('https://sts.cuhk.edu.hk/adfs/ls/'), false);
        assert.equal(isAuthenticatedCuhkProxyUrl('https://login.microsoftonline.com/common'), false);
        assert.equal(
            isAuthenticatedCuhkProxyUrl('https://www.lib.cuhk.edu.hk/en/use/off-campus'),
            false,
        );
        assert.equal(
            isAuthenticatedCuhkProxyUrl('https://www-cambridge-org.easyaccess1.lib.cuhk.edu.hk/core'),
            true,
        );
        assert.equal(
            isAuthenticatedCuhkProxyUrl('https://easyaccess1.lib.cuhk.edu.hk/menu'),
            true,
        );

        const tmpDir = mkdtempSync(join(tmpdir(), 'v2-cuhk-auth-test-'));
        try {
            const config = makeTestConfig(tmpDir);
            const repo = new PaperRepository({
                dataDir: config.app.dataDir,
                papersDir: config.app.papersDir,
                catalogPath: config.app.catalogPath,
            });

            let finishLogin!: () => void;
            let loginInvocations = 0;
            const loginGate = new Promise<void>((resolve) => {
                finishLogin = resolve;
            });

            const { app } = await createWebServer({
                config,
                repository: repo,
                watchCatalog: false,
                authDeps: {
                    loginFn: async (appCfg) => {
                        loginInvocations += 1;
                        await loginGate;
                        mkdirSync(dirname(appCfg.authStatePath), { recursive: true });
                        writeFileSync(appCfg.authStatePath, JSON.stringify({ cookies: [] }), 'utf8');
                        return { statePath: appCfg.authStatePath, cookieCount: 3 };
                    },
                    checkFn: async () => ({
                        ok: true,
                        finalUrl: 'https://www-cambridge-org.easyaccess1.lib.cuhk.edu.hk/core',
                        status: 'ok',
                        proxied: true,
                    }),
                },
            });

            try {
                const auth = { authorization: basicAuthHeader('admin', 'P@ssW0rd') };

                // Localhost default enables canTriggerLocalLogin and exposes verified EZproxy loginUrl
                const initialRes = await app.inject({
                    method: 'GET',
                    url: '/api/system/auth-status',
                    headers: auth,
                });
                assert.equal(initialRes.statusCode, 200);
                const initial = initialRes.json() as {
                    ok: boolean;
                    canTriggerLocalLogin: boolean;
                    loggingIn: boolean;
                    loginUrl: string;
                };
                assert.equal(initial.ok, false);
                assert.equal(initial.canTriggerLocalLogin, true);
                assert.equal(initial.loggingIn, false);
                assert.match(initial.loginUrl, /^https:\/\/easyaccess\d*\.lib\.cuhk\.edu\.hk\/login\?qurl=/);

                // First POST /api/system/auth-login starts login
                const login1 = await app.inject({
                    method: 'POST',
                    url: '/api/system/auth-login',
                    headers: auth,
                });
                assert.equal(login1.statusCode, 200);
                const login1Json = login1.json() as { started: boolean; alreadyRunning?: boolean; loginUrl: string };
                assert.equal(login1Json.started, true);
                assert.equal(login1Json.alreadyRunning, undefined);
                assert.equal(login1Json.loginUrl, initial.loginUrl);

                // Second concurrent POST deduplicates cleanly without opening a second browser
                const login2 = await app.inject({
                    method: 'POST',
                    url: '/api/system/auth-login',
                    headers: auth,
                });
                const login2Json = login2.json() as { started: boolean; alreadyRunning?: boolean };
                assert.equal(login2Json.started, true);
                assert.equal(login2Json.alreadyRunning, true);
                assert.equal(loginInvocations, 1);

                // While login is in progress, snapshot reports loggingIn: true
                const during = (
                    await app.inject({
                        method: 'GET',
                        url: '/api/system/auth-status',
                        headers: auth,
                    })
                ).json() as { loggingIn: boolean };
                assert.equal(during.loggingIn, true);

                // Finish login -> AuthStatusService auto-refreshes to ok: true & loggingIn: false
                finishLogin();
                let finalStatus = { ok: false, loggingIn: true, proxied: false };
                for (let i = 0; i < 30; i++) {
                    finalStatus = (
                        await app.inject({
                            method: 'GET',
                            url: '/api/system/auth-status',
                            headers: auth,
                        })
                    ).json() as { ok: boolean; loggingIn: boolean; proxied: boolean };
                    if (!finalStatus.loggingIn && finalStatus.ok) break;
                    await new Promise((r) => setTimeout(r, 20));
                }
                assert.equal(finalStatus.ok, true);
                assert.equal(finalStatus.proxied, true);
                assert.equal(finalStatus.loggingIn, false);
            } finally {
                await app.close();
            }

            // Remote / non-localhost host disables Playwright bootstrap and returns loginUrl fallback
            const remoteConfig = loadWebConfig({
                host: '0.0.0.0',
                authEnabled: true,
                authUser: 'admin',
                authPass: 'P@ssW0rd',
                webDistDir: join(tmpDir, 'no-dist'),
                jobsFilePath: join(tmpDir, 'data', 'web-jobs-remote.json'),
                sqliteDbPath: join(tmpDir, 'data', 'library-remote.db'),
                app: {
                    rootDir: tmpDir,
                    dataDir: join(tmpDir, 'data'),
                    papersDir: join(tmpDir, 'data', 'papers'),
                    catalogPath: join(tmpDir, 'data', 'catalog.jsonl'),
                    exportsDir: join(tmpDir, 'data', 'exports'),
                    authStatePath: join(tmpDir, 'auth', 'missing.json'),
                },
            });
            let remoteLoginCalled = false;
            const { app: remoteApp } = await createWebServer({
                config: remoteConfig,
                repository: repo,
                watchCatalog: false,
                authDeps: {
                    loginFn: async () => {
                        remoteLoginCalled = true;
                        return { statePath: '', cookieCount: 0 };
                    },
                },
            });
            try {
                const auth = { authorization: basicAuthHeader('admin', 'P@ssW0rd') };
                const statusRes = (
                    await remoteApp.inject({
                        method: 'GET',
                        url: '/api/system/auth-status',
                        headers: auth,
                    })
                ).json() as { canTriggerLocalLogin: boolean; loginUrl: string };
                assert.equal(statusRes.canTriggerLocalLogin, false);
                assert.match(statusRes.loginUrl, /easyaccess\d*\.lib\.cuhk\.edu\.hk\/login\?qurl=/);

                const loginRes = (
                    await remoteApp.inject({
                        method: 'POST',
                        url: '/api/system/auth-login',
                        headers: auth,
                    })
                ).json() as { started: boolean; loginUrl: string };
                assert.equal(loginRes.started, false);
                assert.equal(loginRes.loginUrl, statusRes.loginUrl);
                assert.equal(remoteLoginCalled, false);
            } finally {
                await remoteApp.close();
            }
        } finally {
            rmSync(tmpDir, { recursive: true, force: true });
        }
    });
});
