import { existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
    DEFAULT_CUHK_LIBGUIDE_URLS,
    fetchCuhkLibGuides,
} from './adapters/cuhk-libguides.js';
import { defaultAdapterRegistry } from './adapters/registry.js';
import { runAuthCheck, runAuthLogin } from './auth/bootstrap.js';
import { loadConfig } from './config.js';
import { runPaperCrawl, type CrawlTargetInput } from './crawler/orchestrator.js';
import {
    computePacedDelayMs,
    estimatePacedSchedule,
    formatDuration,
    interruptibleSleep,
    parseIntervalMinutes,
    runPacedDownload,
} from './crawler/paced-downloader.js';
import { resolveDoiViaCrossref } from './discovery/crossref.js';
import {
    getDefaultOpenSourcesForDiscipline,
    OPEN_DATABASE_PRESETS,
    resolveOpenDoi,
    searchOpenDatabases,
} from './discovery/open-databases.js';
import {
    fetchOpenAlexCitedBy,
    PUBLISHER_PRESETS,
    searchOpenAlex,
} from './discovery/openalex.js';
import { lookupUnpaywall } from './discovery/unpaywall.js';
import { extractPdfTextFromFile } from './extractors/pdf-text.js';
import {
    AuthModeSchema,
    DisciplineSchema,
    normalizeDoi,
    SearchQuerySchema,
    SearchSortSchema,
} from './schemas.js';
import { exportCatalogToFiles } from './storage/exporters.js';
import { PaperRepository, writeFileAtomic } from './storage/repository.js';
import { searchLocalLibrary, summarizeLibrarySubjects } from './storage/search.js';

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
  open       Search & download papers from FREE open-access databases (NO university account required!)
             --query, -q <text>      Search query (e.g. 'Aristotle phronesis')
             --keywords, -k <k1,k2>  Comma-separated keywords (can combine with --query)
             --sources, -s <list>    Open databases (e.g. doaj,zenodo,openalex-oa,core,philpapers,philsci,ergo,phimp,olh,johd,rdjhss,joad,ads,scienceopen or 'all')
             --discipline, -d <name> archaeology | history | philosophy | humanities (default: humanities)
             --urls <u1,u2,...>      Direct open-access article/PDF URLs (e.g. Zenodo, OLH, JSTOR Open)
             --dois <d1,d2,...>      Direct DOIs (resolved via Zenodo + Crossref + DataCite + Unpaywall)
             --year-from <YYYY>      Filter start publication year
             --year-to <YYYY>        Filter end publication year
             --limit, -l <N>         Max papers to discover/download (default: 5)
             --interval, -i <min>    Optional pacing between downloads in minutes (e.g. 1, 5, 10)
             --no-jitter             Disable +/-15% random jitter when --interval is set
             --discover-only         Search & save metadata to catalog without downloading PDFs
             --headed                Run Playwright visibly if HTML/PDF browser fallback is needed
             --dry-run               Preview matched open-access papers without saving or downloading
             --list-sources          List all supported free open-access research databases

  download   Discover & download papers by publisher, discipline, and keywords on a paced anti-bot schedule
             --publishers, -p <list> Comma-separated publishers (e.g. cambridge,oxford,springer,elsevier,brill,degruyter,muse,pdcnet,wiley,tandf,sage,uchicago)
             --discipline, -d <list> Comma-separated disciplines: archaeology | history | philosophy | humanities
             --query, -q <text>      Search query (e.g. '"Late Bronze Age" collapse')
             --keywords, -k <k1,k2>  Comma-separated keywords (can combine with --query)
             --sort <mode>           relevance (default) | citations (re-rank top relevant papers by citation count)
             --interval, -i <min>    Minutes between each paper download: 1, 5, 10 (or 1m/5m/10m; default: 1)
             --no-jitter             Disable +/-15% human-like random timing jitter
             --auth-mode <mode>      open-access-only | ezproxy | shibboleth | campus-vpn
             --year-from <YYYY>      Filter start publication year
             --year-to <YYYY>        Filter end publication year
             --oa-only               Only select Open Access papers
             --limit, -l <N>         Max papers to download (default: 5)
             --headed                Run Playwright visibly (non-headless)
             --dry-run               Preview matched papers & estimated total process time without downloading
             --list-publishers       Show all built-in publisher presets

  discover   Search OpenAlex (with automatic Crossref fallback on 429) + optional Unpaywall OA lookup
             --query <text>          Required search query (e.g. '"Karahantepe" "Pre-Pottery Neolithic"')
             --discipline <name>     archaeology | history | philosophy | humanities (default: humanities)
             --publishers <p1,p2>    Optional comma-separated publisher filter (e.g. cambridge,springer)
             --sort <mode>           relevance (default) | citations (top-cited relevant papers)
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

  search     Search locally downloaded papers by keywords, subjects/disciplines, and full text
             --query, -q <text>      Keyword/phrase query (e.g. '"practical wisdom" aristotle')
             --keywords, -k <k1,k2>  Comma-separated keywords to match
             --subject, -s <s1,s2>   Filter by subject or discipline (e.g. philosophy, history, "bronze age")
             --discipline, -d <name> Alias for --subject
             --author <name>         Filter by author name
             --year-from <YYYY>      Filter start publication year
             --year-to <YYYY>        Filter end publication year
             --format <pdf|html>     Restrict to downloaded PDF or HTML papers
             --all                   Include metadata-only catalog papers (not yet downloaded)
             --metadata-only         Search metadata only (skip fulltext.txt / fulltext.md)
             --any                   Match ANY keyword instead of requiring ALL keywords
             --list-subjects         List all disciplines and top subject keywords in your library
             --limit, -l <N>         Max results to display (default: 20)
             --json                  Output structured JSON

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

/**
 * Strips leading `--` separators passed through by `pnpm run <script> -- --flag`.
 */
function stripLeadingDashDash(args: string[]): string[] {
    return args[0] === '--' ? args.slice(1) : args;
}

async function handleOpen(rawArgs: string[]): Promise<void> {
    const args = stripLeadingDashDash(rawArgs);
    const baseConfig = loadConfig();
    const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options: {
            query: { type: 'string', short: 'q' },
            keywords: { type: 'string', short: 'k' },
            sources: { type: 'string', short: 's' },
            discipline: { type: 'string', short: 'd', default: 'humanities' },
            urls: { type: 'string' },
            dois: { type: 'string' },
            'year-from': { type: 'string' },
            'year-to': { type: 'string' },
            limit: { type: 'string', short: 'l', default: '5' },
            interval: { type: 'string', short: 'i' },
            'no-jitter': { type: 'boolean', default: false },
            'discover-only': { type: 'boolean', default: false },
            headed: { type: 'boolean', default: false },
            'dry-run': { type: 'boolean', default: false },
            'list-sources': { type: 'boolean', default: false },
        },
        strict: true,
    });

    if (values['list-sources']) {
        console.log('\nSupported Free Open-Access Research Databases (no university login required):\n');
        for (const [id, preset] of Object.entries(OPEN_DATABASE_PRESETS)) {
            if (id === 'philarchive') continue; // alias of philpapers
            const focus = preset.disciplineFocus.padEnd(11);
            const aliasNote = id === 'philpapers' ? ' (alias: philarchive)' : '';
            console.log(
                `- ${id.padEnd(13)} | ${focus} | ${preset.name}${aliasNote}\n  ${preset.description}\n  ${preset.homepage}`,
            );
        }
        console.log('\nDefault sources by discipline:');
        for (const d of ['philosophy', 'archaeology', 'history', 'humanities'] as const) {
            console.log(`  - ${d.padEnd(11)}: ${getDefaultOpenSourcesForDiscipline(d).join(', ')}`);
        }
        console.log('\nUse "--sources all" to query all open databases at once, or pass "--dois" / "--urls" for direct legal OA downloads.');
        return;
    }

    const discipline = DisciplineSchema.parse((values.discipline ?? 'humanities').toLowerCase());
    const limit = Math.max(1, Number.parseInt(values.limit ?? '5', 10));
    const intervalMinutes = values.interval ? parseIntervalMinutes(values.interval) : 0;
    const jitterEnabled = !values['no-jitter'];

    // Always force open-access-only mode so no CUHK cookies or proxy are ever required
    const config = {
        ...baseConfig,
        authMode: 'open-access-only' as const,
        headless: values.headed ? false : baseConfig.headless,
    };

    const queryParts = [
        ...(values.query ? [values.query.trim()] : []),
        ...splitCsv(values.keywords),
        ...positionals.map((s) => s.trim()),
    ].filter(Boolean);
    const combinedQuery = queryParts.join(' ').trim();
    const directUrls = splitCsv(values.urls);
    const directDois = splitCsv(values.dois);

    if (!combinedQuery && directUrls.length === 0 && directDois.length === 0) {
        throw new Error(
            'Provide --query "<terms>" (or --keywords), --dois "<d1,d2>", --urls "<u1,u2>", or run "--list-sources".',
        );
    }

    const repo = new PaperRepository({
        dataDir: config.dataDir,
        papersDir: config.papersDir,
        catalogPath: config.catalogPath,
    });

    const targets: CrawlTargetInput[] = [];
    const discoveredPapers = [];

    if (combinedQuery) {
        const requestedSources = splitCsv(values.sources);
        const effectiveSources =
            requestedSources.length > 0
                ? requestedSources
                : getDefaultOpenSourcesForDiscipline(discipline);

        console.log(
            `Searching open-access databases [${effectiveSources.join(', ')}] (discipline=${discipline}, no university login required): "${combinedQuery}" (limit=${limit})...`,
        );

        const searchResult = await searchOpenDatabases({
            query: combinedQuery,
            sources: requestedSources.length > 0 ? requestedSources : undefined,
            discipline,
            yearFrom: values['year-from'] ? Number.parseInt(values['year-from'], 10) : undefined,
            yearTo: values['year-to'] ? Number.parseInt(values['year-to'], 10) : undefined,
            limit,
            enrichUnpaywall: true,
            contactEmail: config.contactEmail,
            coreApiKey: config.coreApiKey,
            openalexApiKey: config.openalexApiKey,
        });

        const countSummary = Object.entries(searchResult.sourceCounts)
            .map(([src, count]) => `${src}=${count}`)
            .join(', ');
        if (countSummary) {
            console.log(`Source hits: ${countSummary}`);
        }
        for (const warning of searchResult.warnings) {
            console.warn(`Warning: ${warning}`);
        }

        discoveredPapers.push(...searchResult.papers);
        for (const p of searchResult.papers) {
            targets.push({
                url: p.canonicalUrl,
                doi: p.doi,
                discipline: p.discipline ?? discipline,
                sourceDatabase: p.sourceDatabase,
                oaPdfUrl: p.oaPdfUrl,
                metadataSeed: p,
            });
        }
    }

    for (const url of directUrls) {
        targets.push({
            url,
            discipline,
            sourceDatabase: 'open-direct-url',
        });
    }

    for (const rawDoi of directDois) {
        const doi = normalizeDoi(rawDoi);
        if (!doi) {
            console.warn(`Skipping invalid DOI: ${rawDoi}`);
            continue;
        }
        const resolved = await resolveOpenDoi(doi, {
            discipline,
            contactEmail: config.contactEmail,
        });
        if (resolved) {
            discoveredPapers.push(resolved);
        }
        targets.push({
            url: resolved?.canonicalUrl ?? `https://doi.org/${doi}`,
            doi,
            discipline: resolved?.discipline ?? discipline,
            sourceDatabase: resolved?.sourceDatabase ?? 'open-doi',
            oaPdfUrl: resolved?.oaPdfUrl,
            metadataSeed: resolved ?? undefined,
        });
    }

    console.log(`\nFound ${targets.length} open-access candidate(s):\n`);
    for (const [idx, t] of targets.entries()) {
        const m = t.metadataSeed;
        const title = m?.title ?? t.url;
        const year = m?.year ?? 'n.d.';
        const src = t.sourceDatabase ?? 'open';
        const oaTag = t.oaPdfUrl ? '[Direct OA PDF]' : '[OA Landing Page]';
        console.log(
            `${idx + 1}. (${year}) ${title}\n` +
                `   Source: ${src} | Publisher: ${m?.publisher ?? 'N/A'} | ${oaTag}\n` +
                `   URL: ${t.oaPdfUrl ?? t.url}`,
        );
    }

    if (targets.length === 0) {
        console.log('No open-access papers matched your query. Try broader terms or "--sources all".');
        return;
    }

    if (values['dry-run']) {
        const { planned } = await runPaperCrawl(config, repo, {
            targets,
            limit: targets.length,
            dryRun: true,
        });
        if (intervalMinutes > 0) {
            const est = estimatePacedSchedule(planned.length, intervalMinutes, jitterEnabled);
            console.log(
                `\n[dry-run] Pace: 1 paper every ${intervalMinutes} min${jitterEnabled ? ' (±15% jitter)' : ''} | Estimated time: ${est.formattedRange}`,
            );
        }
        console.log(`\n[dry-run] Planned ${planned.length} open-access download(s) (AUTH_MODE=open-access-only):`);
        for (const item of planned) {
            const skip = item.skipReason ? ` [SKIP: ${item.skipReason}]` : '';
            console.log(`- ${item.paperId} | adapter=${item.adapterId} | tier=${item.tier}${skip}`);
        }
        return;
    }

    // Save discovered metadata records to local catalog immediately
    for (const p of discoveredPapers) {
        repo.upsertMetadata(p);
    }
    if (discoveredPapers.length > 0) {
        console.log(`\nSaved ${discoveredPapers.length} open-access record(s) to ${config.catalogPath}`);
    }

    if (values['discover-only']) {
        console.log('Discover-only mode: skipped downloading PDF/HTML files.');
        return;
    }

    const startedMs = Date.now();
    if (intervalMinutes > 0) {
        const est = estimatePacedSchedule(targets.length, intervalMinutes, jitterEnabled);
        console.log(
            `\nDownloading ${targets.length} open-access paper(s) paced at 1 paper every ${intervalMinutes} min (est. ${est.formattedRange})...`,
        );

        const controller = new AbortController();
        const onSigInt = () => {
            console.log('\nReceived Ctrl+C — stopping gracefully after current paper...');
            controller.abort();
        };
        process.once('SIGINT', onSigInt);

        const totals = {
            processed: 0,
            pdfsDownloaded: 0,
            htmlSaved: 0,
            paywalled: 0,
            errors: 0,
        };

        try {
            for (const [idx, target] of targets.entries()) {
                if (controller.signal.aborted) break;
                const label = target.metadataSeed?.title ?? target.url;
                console.log(`\n[${idx + 1}/${targets.length}] Fetching: ${label}`);
                const { stats } = await runPaperCrawl(config, repo, {
                    targets: [target],
                    limit: 1,
                });
                totals.processed += stats.processed;
                totals.pdfsDownloaded += stats.pdfsDownloaded;
                totals.htmlSaved += stats.htmlSaved;
                totals.paywalled += stats.paywalled;
                totals.errors += stats.errors;

                if (idx < targets.length - 1 && !controller.signal.aborted) {
                    const waitMs = computePacedDelayMs(intervalMinutes, { jitter: jitterEnabled });
                    console.log(`Waiting ${formatDuration(waitMs)} before next open-access paper...`);
                    const ok = await interruptibleSleep(waitMs, controller.signal);
                    if (!ok) break;
                }
            }
        } finally {
            process.off('SIGINT', onSigInt);
        }

        console.log(
            `\nOpen-access paced download finished in ${formatDuration(Date.now() - startedMs)}:`,
            totals,
        );
        return;
    }

    console.log(`\nDownloading up to ${targets.length} open-access paper(s) (AUTH_MODE=open-access-only)...`);
    const { stats } = await runPaperCrawl(config, repo, {
        targets,
        limit: targets.length,
    });
    console.log(
        `\nOpen-access download finished in ${formatDuration(Date.now() - startedMs)}:`,
        stats,
    );
}

async function handleDownload(rawArgs: string[]): Promise<void> {
    const args = stripLeadingDashDash(rawArgs);
    const baseConfig = loadConfig();
    const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options: {
            publishers: { type: 'string', short: 'p' },
            discipline: { type: 'string', short: 'd', default: 'humanities' },
            query: { type: 'string', short: 'q' },
            keywords: { type: 'string', short: 'k' },
            sort: { type: 'string', default: 'relevance' },
            interval: { type: 'string', short: 'i', default: '1' },
            'no-jitter': { type: 'boolean', default: false },
            'auth-mode': { type: 'string' },
            'year-from': { type: 'string' },
            'year-to': { type: 'string' },
            'oa-only': { type: 'boolean', default: false },
            limit: { type: 'string', short: 'l', default: '5' },
            headed: { type: 'boolean', default: false },
            'dry-run': { type: 'boolean', default: false },
            'list-publishers': { type: 'boolean', default: false },
        },
        strict: true,
    });

    if (values['list-publishers']) {
        console.log('\nBuilt-in Publisher Presets (for --publishers):\n');
        const seen = new Set<string>();
        for (const [alias, preset] of Object.entries(PUBLISHER_PRESETS)) {
            const key = preset.openalexIds.join(',');
            const note = seen.has(key) ? ' (alias)' : '';
            seen.add(key);
            console.log(
                `- ${alias.padEnd(16)} -> ${preset.label}${note} [${preset.openalexIds.join(', ')}]`,
            );
        }
        console.log('\nYou can also pass any custom publisher name (resolved dynamically via OpenAlex / Crossref).');
        return;
    }

    const keywords = [
        ...(values.query ? [values.query.trim()] : []),
        ...splitCsv(values.keywords),
        ...positionals.map((s) => s.trim()),
    ].filter(Boolean);

    if (keywords.length === 0) {
        throw new Error(
            'Missing keywords/query. Provide --query "<terms>" and/or --keywords "k1,k2" (or run with --list-publishers).',
        );
    }

    const disciplines = splitCsv(values.discipline).map((d) => DisciplineSchema.parse(d.toLowerCase()));
    const publishers = splitCsv(values.publishers);
    const sort = SearchSortSchema.parse((values.sort ?? 'relevance').toLowerCase());
    const intervalMinutes = parseIntervalMinutes(values.interval, 1);
    const limit = Math.max(1, Number.parseInt(values.limit ?? '5', 10));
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

    const controller = new AbortController();
    const onSigInt = () => {
        console.log('\nReceived Ctrl+C — stopping gracefully after current step...');
        controller.abort();
    };
    process.once('SIGINT', onSigInt);

    try {
        const report = await runPacedDownload(config, repo, {
            publishers,
            disciplines: disciplines.length > 0 ? disciplines : ['humanities'],
            keywords,
            sort,
            yearFrom: values['year-from'] ? Number.parseInt(values['year-from'], 10) : undefined,
            yearTo: values['year-to'] ? Number.parseInt(values['year-to'], 10) : undefined,
            openAccessOnly: values['oa-only'],
            enrichUnpaywall: true,
            limit,
            intervalMinutes,
            jitter: !values['no-jitter'],
            dryRun: values['dry-run'],
            signal: controller.signal,
        });

        if (values['dry-run']) {
            console.log(
                `\n[dry-run] Found ${report.discoveredCount} candidate(s) ` +
                    `(${report.skippedAlreadyDownloaded} already downloaded, ${report.queuedCount} queued to download):`,
            );
            console.log(
                `[dry-run] Pace: 1 paper every ${report.intervalMinutes} min` +
                    `${report.jitterEnabled ? ' (±15% jitter)' : ' (fixed)'} | ` +
                    `Estimated total process time: ${report.scheduleEstimate.formattedRange} | AUTH_MODE=${config.authMode}\n`,
            );
            for (const [idx, item] of report.planned.entries()) {
                const p = item.paper;
                const oaTag = p.oaPdfUrl ? '[OA PDF]' : '[Institutional/Paywalled]';
                const citeTag =
                    p.citationCount !== undefined ? ` | Cited by: ${p.citationCount}` : '';
                console.log(
                    `${idx + 1}. (${p.year ?? 'n.d.'}) ${p.title}\n` +
                        `   ID: ${p.id} | Publisher: ${p.publisher ?? 'N/A'} | Discipline: ${p.discipline ?? 'humanities'}${citeTag} | ${oaTag}\n` +
                        `   Adapter: ${item.plan?.adapterId ?? 'generic'} | Tier: ${item.plan?.tier ?? 'tier3_playwright'}\n` +
                        `   Outbound: ${item.plan?.outboundUrl ?? p.canonicalUrl}`,
                );
            }
            return;
        }

        console.log('\n=== Paced Download Timing & Summary ===');
        console.log(`Started             : ${report.startedAt}`);
        console.log(`Finished            : ${report.finishedAt}`);
        console.log(`Total process time  : ${formatDuration(report.totalDurationMs)}`);
        console.log(`Active download time: ${formatDuration(report.activeDownloadMs)}`);
        console.log(`Total anti-bot wait : ${formatDuration(report.totalWaitMs)}`);
        console.log(`Avg fetch / paper   : ${formatDuration(report.avgPerPaperMs)}`);
        console.log(
            `Interval setting    : ${report.intervalMinutes} min/paper${report.jitterEnabled ? ' (±15% jitter)' : ''}`,
        );
        console.log(
            `Results             : discovered=${report.discoveredCount} | skipped_existing=${report.skippedAlreadyDownloaded} | processed=${report.processed} | pdfs=${report.pdfsDownloaded} | html=${report.htmlSaved} | paywalled=${report.paywalled} | errors=${report.errors}`,
        );

        if (report.perPaperTimings.length > 0) {
            console.log('\nPer-Paper Timing Breakdown:');
            for (const t of report.perPaperTimings) {
                const waitStr = t.waitBeforeNextMs > 0 ? ` + waited ${formatDuration(t.waitBeforeNextMs)}` : '';
                console.log(
                    `  ${t.index}. [${t.status}] ${t.paperId} (${t.publisher ?? 'N/A'}) — fetch ${formatDuration(t.durationMs)}${waitStr}`,
                );
            }
        }

        if (report.authExpired) {
            console.error(
                '\nSession expired mid-run. Run "pnpm run auth:login" and re-run the command (already downloaded PDFs are skipped automatically).',
            );
            process.exitCode = 2;
        }
    } finally {
        process.off('SIGINT', onSigInt);
    }
}

async function handleDiscover(rawArgs: string[]): Promise<void> {
    const args = stripLeadingDashDash(rawArgs);
    const config = loadConfig();
    const { values } = parseArgs({
        args,
        options: {
            query: { type: 'string', short: 'q' },
            discipline: { type: 'string', short: 'd', default: 'humanities' },
            publishers: { type: 'string', short: 'p' },
            sort: { type: 'string', default: 'relevance' },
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
            apiKey: config.openalexApiKey,
        });
    } else {
        if (!values.query) {
            throw new Error('Missing required option: --query "<search terms>" (or --cited-by <id>)');
        }
        const disciplines = splitCsv(values.discipline).map((d) =>
            DisciplineSchema.parse(d.toLowerCase()),
        );
        const publishers = splitCsv(values.publishers);
        const sort = SearchSortSchema.parse((values.sort ?? 'relevance').toLowerCase());
        const searchQuery = SearchQuerySchema.parse({
            discipline: disciplines[0] ?? 'humanities',
            disciplines: disciplines.length > 0 ? disciplines : undefined,
            publishers: publishers.length > 0 ? publishers : undefined,
            terms: [values.query],
            sort,
            yearFrom: values['year-from'] ? Number.parseInt(values['year-from'], 10) : undefined,
            yearTo: values['year-to'] ? Number.parseInt(values['year-to'], 10) : undefined,
            openAccessOnly: values['oa-only'],
            maxResults: limit,
        });

        const pubTag = publishers.length > 0 ? ` | publishers=${publishers.join(',')}` : '';
        const sortTag = sort === 'citations' ? ' | sort=citations' : '';
        console.log(
            `Searching OpenAlex [${disciplines.join(',')}${pubTag}${sortTag}]: ${searchQuery.terms.join(' ')} (limit=${searchQuery.maxResults})...`,
        );
        papers = await searchOpenAlex(searchQuery, {
            contactEmail: config.contactEmail,
            apiKey: config.openalexApiKey,
        });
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
        const citeTag = p.citationCount !== undefined ? ` | Cited by: ${p.citationCount}` : '';
        console.log(
            `${idx + 1}. (${p.year ?? 'n.d.'}) ${p.title}\n   ID: ${p.id} | Publisher: ${p.publisher ?? 'N/A'} | Venue: ${p.venue ?? 'N/A'}${citeTag} | ${oaTag}\n   URL: ${p.canonicalUrl}`,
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

async function handleCrawl(rawArgs: string[]): Promise<void> {
    const args = stripLeadingDashDash(rawArgs);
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

function handleSearch(rawArgs: string[]): void {
    const args = stripLeadingDashDash(rawArgs);
    const config = loadConfig();
    const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options: {
            query: { type: 'string', short: 'q' },
            keywords: { type: 'string', short: 'k' },
            subject: { type: 'string', short: 's' },
            discipline: { type: 'string', short: 'd' },
            author: { type: 'string' },
            'year-from': { type: 'string' },
            'year-to': { type: 'string' },
            format: { type: 'string' },
            all: { type: 'boolean', default: false },
            'metadata-only': { type: 'boolean', default: false },
            any: { type: 'boolean', default: false },
            'list-subjects': { type: 'boolean', default: false },
            limit: { type: 'string', short: 'l' },
            json: { type: 'boolean', default: false },
        },
        strict: true,
    });

    const repo = new PaperRepository({
        dataDir: config.dataDir,
        papersDir: config.papersDir,
        catalogPath: config.catalogPath,
    });
    const entries = repo.listEntries();
    const paths = { dataDir: config.dataDir, papersDir: config.papersDir };
    const downloadedOnly = !values.all;

    if (values['list-subjects']) {
        const summary = summarizeLibrarySubjects(entries, paths, downloadedOnly);
        if (values.json) {
            console.log(JSON.stringify(summary, null, 2));
            return;
        }
        const scope = downloadedOnly ? 'downloaded papers' : 'all catalog papers';
        console.log(
            `\nLibrary Subjects Summary (${summary.downloadedPapers} downloaded / ${summary.totalPapers} total catalog entries; scope=${scope}):\n`,
        );
        console.log('Disciplines:');
        const discEntries = Object.entries(summary.disciplines).sort((a, b) => b[1] - a[1]);
        if (discEntries.length === 0) {
            console.log('  (none)');
        } else {
            for (const [disc, count] of discEntries) {
                console.log(`  - ${disc}: ${count}`);
            }
        }
        console.log('\nTop Subject Keywords:');
        if (summary.topKeywords.length === 0) {
            console.log('  (none)');
        } else {
            for (const item of summary.topKeywords) {
                console.log(`  - ${item.keyword} (${item.count})`);
            }
        }
        return;
    }

    if (values.format && values.format !== 'pdf' && values.format !== 'html') {
        throw new Error(`Invalid --format "${values.format}". Expected "pdf" or "html".`);
    }

    const combinedQuery = [values.query, ...positionals].filter(Boolean).join(' ').trim() || undefined;
    const subjects = [...splitCsv(values.subject), ...splitCsv(values.discipline)];
    const keywords = splitCsv(values.keywords);
    const limit = values.limit ? Number.parseInt(values.limit, 10) : 20;

    const hits = searchLocalLibrary(
        entries,
        {
            query: combinedQuery,
            keywords,
            subjects,
            author: values.author,
            yearFrom: values['year-from'] ? Number.parseInt(values['year-from'], 10) : undefined,
            yearTo: values['year-to'] ? Number.parseInt(values['year-to'], 10) : undefined,
            downloadedOnly,
            format: values.format as 'pdf' | 'html' | undefined,
            includeFullText: !values['metadata-only'],
            matchAny: values.any,
            limit,
        },
        paths,
    );

    if (values.json) {
        console.log(
            JSON.stringify(
                hits.map((h) => ({
                    id: h.entry.metadata.id,
                    title: h.entry.metadata.title,
                    year: h.entry.metadata.year,
                    discipline: h.entry.metadata.discipline,
                    authors: h.entry.metadata.authors.map((a) => a.name),
                    venue: h.entry.metadata.venue,
                    keywords: h.entry.metadata.keywords,
                    score: h.score,
                    matchedTerms: h.matchedTerms,
                    matchedSubjects: h.matchedSubjects,
                    matchedFields: h.matchedFields,
                    snippets: h.snippets,
                    files: h.files,
                })),
                null,
                2,
            ),
        );
        return;
    }

    const scopeLabel = downloadedOnly ? 'downloaded papers' : 'all catalog papers';
    console.log(`\nFound ${hits.length} matching paper(s) in ${scopeLabel}:\n`);
    if (hits.length === 0) {
        console.log('Tip: Try "--any" for OR matching, "--all" to include non-downloaded catalog entries, or "--list-subjects" to see available subjects.');
        return;
    }

    const cwd = process.cwd();
    const toDisplayPath = (p?: string) => (p ? relative(cwd, p) : undefined);

    for (const [idx, hit] of hits.entries()) {
        const m = hit.entry.metadata;
        const authors =
            m.authors.length > 0
                ? m.authors
                      .slice(0, 3)
                      .map((a) => a.name)
                      .join(', ') + (m.authors.length > 3 ? ' et al.' : '')
                : 'Unknown author';
        const disc = m.discipline ?? 'unclassified';
        const formats: string[] = [];
        if (hit.files.pdf) formats.push('PDF');
        if (hit.files.markdown || hit.files.html) formats.push('HTML');
        const formatTag = formats.length > 0 ? `[${formats.join('+')}]` : '[Metadata only]';

        console.log(`${idx + 1}. (${m.year ?? 'n.d.'}) ${m.title}`);
        console.log(
            `   ID: ${m.id} | Subject: ${disc} | Venue: ${m.venue ?? 'N/A'} | ${formatTag}`,
        );
        console.log(`   Authors: ${authors}`);
        if (m.keywords.length > 0) {
            console.log(`   Keywords: ${m.keywords.slice(0, 8).join(', ')}`);
        }
        if (hit.matchedFields.length > 0) {
            console.log(
                `   Matched in: ${hit.matchedFields.join(', ')} (score=${hit.score})`,
            );
        }
        for (const snippet of hit.snippets) {
            console.log(`   Snippet [${snippet.source}]: ${snippet.text}`);
        }
        const fileParts: string[] = [];
        if (hit.files.pdf) fileParts.push(`pdf=${toDisplayPath(hit.files.pdf)}`);
        if (hit.files.markdown) fileParts.push(`md=${toDisplayPath(hit.files.markdown)}`);
        if (hit.files.text) fileParts.push(`txt=${toDisplayPath(hit.files.text)}`);
        if (fileParts.length > 0) {
            console.log(`   Files: ${fileParts.join(' | ')}`);
        }
        console.log('');
    }
}

async function handleLibGuides(rawArgs: string[]): Promise<void> {
    const args = stripLeadingDashDash(rawArgs);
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
    const rest = stripLeadingDashDash(args.slice(1));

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
        case 'open':
            await handleOpen(rest);
            break;
        case 'download':
            await handleDownload(rest);
            break;
        case 'discover':
            await handleDiscover(rest);
            break;
        case 'crawl':
            await handleCrawl(rest);
            break;
        case 'search':
            handleSearch(rest);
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
