import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
    DEFAULT_CUHK_LIBGUIDE_URLS,
    fetchCuhkLibGuides,
} from './adapters/cuhk-libguides.js';
import { defaultAdapterRegistry } from './adapters/registry.js';
import { runAuthCheck, runAuthLogin } from './auth/bootstrap.js';
import { loadConfig } from './config.js';
import { runPaperCrawl, type CrawlTargetInput } from './crawler/orchestrator.js';
import { resolveDoiViaCrossref } from './discovery/crossref.js';
import { fetchOpenAlexCitedBy, searchOpenAlex } from './discovery/openalex.js';
import { lookupUnpaywall } from './discovery/unpaywall.js';
import { extractPdfTextFromFile } from './extractors/pdf-text.js';
import {
    AuthModeSchema,
    DisciplineSchema,
    normalizeDoi,
    SearchQuerySchema,
} from './schemas.js';
import { exportCatalogToFiles } from './storage/exporters.js';
import { PaperRepository, writeFileAtomic } from './storage/repository.js';

const PUBLISHER_LOGIN_TABS: Record<string, string> = {
    sciencedirect: 'https://www.sciencedirect.com/',
    proquest: 'https://www.proquest.com/philosophersindex/index?accountid=10371',
    yale: 'https://ehrafarchaeology-yale-edu.easyaccess1.lib.cuhk.edu.hk/',
    pdcnet: 'https://www-pdcnet-org.easyaccess1.lib.cuhk.edu.hk/PDC_Viewentries-ng/index.jsp',
    cambridge: 'https://www.cambridge.org/core',
    oxford: 'https://academic.oup.com/',
    jstor: 'https://www.jstor.org/',
    muse: 'https://muse.jhu.edu/',
};

function printUsage(): void {
    console.log(`
human-hub-research-paper — Academic Research Paper Discovery & Scraping CLI

Usage:
  pnpm start <command> [options]

Commands:
  discover   Search OpenAlex (+ optional Unpaywall OA lookup & Tier 1 OA PDF download)
             --query <text>          Required search query (e.g. '"Karahantepe" "Pre-Pottery Neolithic"')
             --discipline <name>     archaeology | history | philosophy | humanities (default: humanities)
             --year-from <YYYY>      Filter start publication year
             --year-to <YYYY>        Filter end publication year
             --oa-only               Only return Open Access papers
             --limit <N>             Max papers to fetch (default: 10)
             --enrich-unpaywall      Check Unpaywall API for OA PDFs on missing links
             --download-oa           Download legal OA PDFs immediately (Tier 1 HTTP)
             --cited-by <openalexId> Forward citation chaining on an OpenAlex work ID
             --dry-run               Preview results without writing files

  crawl      Acquire metadata, HTML full-text, and PDFs across multiple publishers
             --urls <u1,u2,...>      Comma-separated target article/database URLs
             --dois <d1,d2,...>      Comma-separated DOIs (resolved via Crossref + Unpaywall)
             --from-catalog          Acquire full text for papers already in data/catalog.jsonl
             --auth-mode <mode>      open-access-only | ezproxy | shibboleth | campus-vpn
             --limit <N>             Hard cap on papers per run (default: 10)
             --resume                Preserve Crawlee RequestQueue to resume after auth refresh
             --headed                Run Playwright visibly (non-headless)
             --dry-run               Show planned adapters, proxy URLs, and tiers without crawling

  libguides  Scrape CUHK LibGuides database directories via static HTTP + Cheerio
             --urls <u1,u2,...>      Optional custom LibGuides URLs (defaults to CUHK Humanities guides)

  auth       Manage CUHK institutional login session (Playwright storageState)
             auth login [--publishers sciencedirect,proquest,yale,pdcnet]
             auth check [--url <testUrl>]

  extract    Run/re-run local PDF text extraction & scanned-PDF (needsOcr) detection
  export     Export data/catalog.jsonl to BibTeX (.bib) and CSL-JSON (.json) for Zotero
  adapters   List all registered multi-site publisher adapters and politeness rules
`);
}

function splitCsv(value: string | undefined): string[] {
    if (!value) return [];
    return value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
}

async function handleDiscover(args: string[]): Promise<void> {
    const config = loadConfig();
    const { values } = parseArgs({
        args,
        options: {
            query: { type: 'string', short: 'q' },
            discipline: { type: 'string', short: 'd', default: 'humanities' },
            'year-from': { type: 'string' },
            'year-to': { type: 'string' },
            'oa-only': { type: 'boolean', default: false },
            limit: { type: 'string', short: 'l' },
            'enrich-unpaywall': { type: 'boolean', default: false },
            'download-oa': { type: 'boolean', default: false },
            'cited-by': { type: 'string' },
            'dry-run': { type: 'boolean', default: false },
        },
        strict: true,
    });

    const limit = values.limit ? Number.parseInt(values.limit, 10) : config.defaultLimit;

    let papers = [];
    if (values['cited-by']) {
        console.log(`Fetching OpenAlex citations for ${values['cited-by']} (limit=${limit})...`);
        papers = await fetchOpenAlexCitedBy(values['cited-by'], limit, {
            contactEmail: config.contactEmail,
        });
    } else {
        if (!values.query) {
            throw new Error('Missing required option: --query "<search terms>" (or --cited-by <id>)');
        }
        const searchQuery = SearchQuerySchema.parse({
            discipline: DisciplineSchema.parse(values.discipline),
            terms: [values.query],
            yearFrom: values['year-from'] ? Number.parseInt(values['year-from'], 10) : undefined,
            yearTo: values['year-to'] ? Number.parseInt(values['year-to'], 10) : undefined,
            openAccessOnly: values['oa-only'],
            maxResults: limit,
        });

        console.log(
            `Searching OpenAlex [${searchQuery.discipline}]: ${searchQuery.terms.join(' ')} (limit=${searchQuery.maxResults})...`,
        );
        papers = await searchOpenAlex(searchQuery, { contactEmail: config.contactEmail });
    }

    if (values['enrich-unpaywall']) {
        for (const paper of papers) {
            if (!paper.oaPdfUrl && paper.doi) {
                const upw = await lookupUnpaywall(paper.doi, {
                    contactEmail: config.contactEmail,
                });
                if (upw?.oaPdfUrl) {
                    paper.oaPdfUrl = upw.oaPdfUrl;
                    paper.pdfUrl = paper.pdfUrl ?? upw.oaPdfUrl;
                }
            }
        }
    }

    console.log(`\nFound ${papers.length} papers:\n`);
    for (const [idx, p] of papers.entries()) {
        const oaTag = p.oaPdfUrl ? '[OA PDF]' : '[Paywalled/No OA PDF]';
        console.log(
            `${idx + 1}. (${p.year ?? 'n.d.'}) ${p.title}\n   ID: ${p.id} | Venue: ${p.venue ?? 'N/A'} | ${oaTag}\n   URL: ${p.canonicalUrl}`,
        );
    }

    if (values['dry-run']) {
        console.log('\n[dry-run] Skipped saving to catalog and downloading PDFs.');
        return;
    }

    const repo = new PaperRepository({
        dataDir: config.dataDir,
        papersDir: config.papersDir,
        catalogPath: config.catalogPath,
    });

    for (const p of papers) {
        repo.upsertMetadata(p);
    }
    console.log(`\nSaved ${papers.length} paper records to ${config.catalogPath}`);

    if (values['download-oa']) {
        const oaTargets: CrawlTargetInput[] = papers
            .filter((p) => Boolean(p.oaPdfUrl))
            .map((p) => ({
                url: p.canonicalUrl,
                doi: p.doi,
                discipline: p.discipline,
                sourceDatabase: p.sourceDatabase,
                oaPdfUrl: p.oaPdfUrl,
                metadataSeed: p,
            }));

        if (oaTargets.length === 0) {
            console.log('No Open Access PDFs available to download for this result set.');
            return;
        }

        console.log(`\nDownloading up to ${oaTargets.length} Open Access PDFs (Tier 1 HTTP)...`);
        const { stats } = await runPaperCrawl(
            { ...config, authMode: 'open-access-only' },
            repo,
            { targets: oaTargets, limit: oaTargets.length },
        );
        console.log('Download summary:', stats);
    }
}

async function handleCrawl(args: string[]): Promise<void> {
    const baseConfig = loadConfig();
    const { values } = parseArgs({
        args,
        options: {
            urls: { type: 'string' },
            dois: { type: 'string' },
            'from-catalog': { type: 'boolean', default: false },
            'auth-mode': { type: 'string' },
            limit: { type: 'string', short: 'l' },
            resume: { type: 'boolean', default: false },
            headed: { type: 'boolean', default: false },
            'dry-run': { type: 'boolean', default: false },
        },
        strict: true,
    });

    const authMode = values['auth-mode']
        ? AuthModeSchema.parse(values['auth-mode'])
        : baseConfig.authMode;
    const config = {
        ...baseConfig,
        authMode,
        headless: values.headed ? false : baseConfig.headless,
    };

    const repo = new PaperRepository({
        dataDir: config.dataDir,
        papersDir: config.papersDir,
        catalogPath: config.catalogPath,
    });

    const targets: CrawlTargetInput[] = [];

    for (const url of splitCsv(values.urls)) {
        targets.push({ url });
    }

    for (const rawDoi of splitCsv(values.dois)) {
        const doi = normalizeDoi(rawDoi);
        if (!doi) {
            console.warn(`Skipping invalid DOI: ${rawDoi}`);
            continue;
        }
        const resolved = await resolveDoiViaCrossref(doi, {
            contactEmail: config.contactEmail,
        });
        const unpaywall = await lookupUnpaywall(doi, {
            contactEmail: config.contactEmail,
        });
        targets.push({
            url: resolved?.canonicalUrl ?? `https://doi.org/${doi}`,
            doi,
            oaPdfUrl: unpaywall?.oaPdfUrl ?? resolved?.oaPdfUrl,
            metadataSeed: resolved ?? undefined,
        });
    }

    if (values['from-catalog']) {
        for (const entry of repo.listEntries()) {
            if (!repo.hasArtifact(entry.metadata.id, 'pdf')) {
                targets.push({
                    url: entry.metadata.canonicalUrl,
                    doi: entry.metadata.doi,
                    discipline: entry.metadata.discipline,
                    sourceDatabase: entry.metadata.sourceDatabase,
                    oaPdfUrl: entry.metadata.oaPdfUrl,
                    metadataSeed: entry.metadata,
                });
            }
        }
    }

    if (targets.length === 0) {
        throw new Error(
            'No crawl targets specified. Provide --urls, --dois, or --from-catalog.',
        );
    }

    const limit = values.limit ? Number.parseInt(values.limit, 10) : config.defaultLimit;
    const { planned, stats } = await runPaperCrawl(config, repo, {
        targets,
        limit,
        resume: values.resume,
        dryRun: values['dry-run'],
    });

    if (values['dry-run']) {
        console.log(`\n[dry-run] Planned ${planned.length} crawl target(s) (AUTH_MODE=${config.authMode}):\n`);
        for (const item of planned) {
            const skip = item.skipReason ? ` [SKIP: ${item.skipReason}]` : '';
            console.log(
                `- ${item.paperId} | adapter=${item.adapterId} | tier=${item.tier}${skip}\n  canonical: ${item.canonicalUrl}\n  outbound : ${item.outboundUrl}`,
            );
        }
        return;
    }

    console.log('\nCrawl finished:', stats);
    if (stats.authExpired) {
        console.error(
            '\nSession expired mid-crawl. Run "pnpm run auth:login" and then re-run with "--resume".',
        );
        process.exitCode = 2;
    }
}

async function handleLibGuides(args: string[]): Promise<void> {
    const config = loadConfig();
    const { values } = parseArgs({
        args,
        options: {
            urls: { type: 'string' },
        },
        strict: true,
    });

    const guideUrls = values.urls ? splitCsv(values.urls) : [...DEFAULT_CUHK_LIBGUIDE_URLS];
    console.log(`Fetching ${guideUrls.length} CUHK LibGuide page(s) via HTTP + Cheerio...`);
    const databases = await fetchCuhkLibGuides(guideUrls);

    const outPath = join(config.dataDir, 'cuhk-libguides-databases.json');
    writeFileAtomic(outPath, JSON.stringify(databases, null, 2) + '\n');
    console.log(`Extracted ${databases.length} database entries -> ${outPath}`);
}

async function handleAuth(args: string[]): Promise<void> {
    const config = loadConfig();
    const subcommand = args[0];
    const rest = args.slice(1);

    if (subcommand === 'login') {
        const { values } = parseArgs({
            args: rest,
            options: {
                publishers: { type: 'string' },
            },
            strict: true,
        });
        const extraUrls = splitCsv(values.publishers)
            .map((key) => PUBLISHER_LOGIN_TABS[key.toLowerCase()] ?? key)
            .filter((u) => u.startsWith('http'));

        await runAuthLogin(config, { extraUrls, interactiveConfirm: true });
        return;
    }

    if (subcommand === 'check') {
        const { values } = parseArgs({
            args: rest,
            options: {
                url: { type: 'string' },
            },
            strict: true,
        });
        const result = await runAuthCheck(config, values.url);
        console.log('CUHK Auth Check:', result);
        if (!result.ok) {
            process.exitCode = 1;
        }
        return;
    }

    throw new Error('Usage: pnpm start auth <login|check>');
}

async function handleExtract(): Promise<void> {
    const config = loadConfig();
    const repo = new PaperRepository({
        dataDir: config.dataDir,
        papersDir: config.papersDir,
        catalogPath: config.catalogPath,
    });

    let extractedCount = 0;
    let needsOcrCount = 0;

    for (const entry of repo.listEntries()) {
        const pdfArtifact = entry.artifacts.find((a) => a.format === 'pdf');
        if (!pdfArtifact) continue;

        const absPath = resolve(config.dataDir, pdfArtifact.filePath);
        if (!existsSync(absPath)) continue;

        const result = await extractPdfTextFromFile(absPath);
        const textPath =
            result.text.length > 0
                ? repo.saveExtractedPdfText(entry.metadata, result.text)
                : undefined;

        repo.recordArtifact(entry.metadata.id, {
            ...pdfArtifact,
            pageCount: result.pageCount,
            needsOcr: result.needsOcr,
            extractedTextPath: textPath,
        });

        extractedCount += 1;
        if (result.needsOcr) needsOcrCount += 1;
    }

    console.log(
        `Processed ${extractedCount} PDF(s). Scanned PDFs flagged needsOcr=true: ${needsOcrCount}`,
    );
}

function handleExport(): void {
    const config = loadConfig();
    const repo = new PaperRepository({
        dataDir: config.dataDir,
        papersDir: config.papersDir,
        catalogPath: config.catalogPath,
    });
    const entries = repo.listEntries();
    const { bibtexPath, cslJsonPath } = exportCatalogToFiles(entries, config.exportsDir);
    console.log(`Exported ${entries.length} paper(s):`);
    console.log(`  BibTeX   : ${bibtexPath}`);
    console.log(`  CSL-JSON : ${cslJsonPath}`);
}

function handleListAdapters(): void {
    console.log('\nRegistered Multi-Site Academic Adapters:\n');
    for (const adapter of defaultAdapterRegistry.listAdapters()) {
        const domains = adapter.domains.length > 0 ? adapter.domains.join(', ') : '* (fallback)';
        console.log(
            `- ${adapter.id.padEnd(16)} | auth=${adapter.authStrategy.padEnd(10)} | delay=${adapter.minDelayMs}ms | domains: ${domains}`,
        );
    }
}

async function main(): Promise<void> {
    const [command, ...rest] = process.argv.slice(2);

    if (!command || command === '--help' || command === '-h') {
        printUsage();
        return;
    }

    switch (command) {
        case 'discover':
            await handleDiscover(rest);
            break;
        case 'crawl':
            await handleCrawl(rest);
            break;
        case 'libguides':
            await handleLibGuides(rest);
            break;
        case 'auth':
            await handleAuth(rest);
            break;
        case 'extract':
            await handleExtract();
            break;
        case 'export':
            handleExport();
            break;
        case 'adapters':
            handleListAdapters();
            break;
        default:
            console.error(`Unknown command: "${command}"`);
            printUsage();
            process.exitCode = 1;
    }
}

main().catch((err) => {
    console.error(`\nError: ${(err as Error).message}`);
    process.exitCode = 1;
});
