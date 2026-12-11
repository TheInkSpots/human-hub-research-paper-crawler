# CONTEXT.md — Academic Research Paper Crawler & Scraper Architecture

> **Project:** `human-hub-research-paper`  
> **Status:** Implemented & verified (`pnpm run build` + `pnpm test`: 30/30 passing; CUHK Easy Access & zero-login Open-Access downloads live-verified)  
> **Domain Focus:** Archaeology, History, Philosophy, and Humanities research papers  
> **Goal:** Modular, responsible TypeScript CLI tool to discover, download from **free open-access research databases (no university login required)** or **university-subscribed databases (CUHK Easy Access + 2FA)**, pace-download, crawl, search, and extract HTML & PDF academic papers.

---

## 1. Runtime, Toolchain & Reference Context

- **Runtime & Toolchain** ([`package.json`](package.json), [`tsconfig.json`](tsconfig.json)):
  - Node.js `>= 22` ESM (`"type": "module"`), TypeScript `^7.0.2` (`ES2023`, `NodeNext`, `strict: true`), `pnpm@12.28.0`
  - **Installed dependencies:**
    - `crawlee` (`^4.0.0`) — Playwright crawler orchestration, typed routers, persistent request queues
    - `playwright` (`^1.65.2`) — Headed 2FA auth bootstrap, browser automation, `APIRequestContext`, download & response interception
    - `cheerio` (`^1.2.0`) — Fast static HTML DOM parsing (LibGuides, metadata tags, HTML full-text extraction)
    - `zod` (`^4.6.7`) — Strict runtime schema validation for configs, API responses, metadata, and Crawlee `userData`
    - `unpdf` (`^3.0.0`) — Local PDF text extraction, page counting, and scanned-PDF (`needsOcr`) detection
    - `tsx` (`^4.23.15`) — TypeScript runner & `node:test` test execution
- **Reference Documentation:**
  - [`README.md`](README.md) — User-facing setup, zero-login open-access usage, CLI examples, publisher cookbook, and troubleshooting.
  - [`doc/README.md`](doc/README.md) — Scraping escalation ladder (Hidden APIs → Static HTML → Playwright Network Interception → Crawlee Orchestration).
  - [`doc/target_sites_database.md`](doc/target_sites_database.md) — CUHK institutional access setup, LibGuides, and target humanities databases.
  - [`doc/cuhk_history_database.html`](doc/cuhk_history_database.html) — Real CUHK Western History LibGuide & philosophy/archaeology database URLs used for adapter & selector verification.
  - [`doc/openDatabase.md`](doc/openDatabase.md) — Target list of open-access research databases (all legal open repositories/journals integrated; shadow libraries like Sci-Hub intentionally excluded).

---

## 2. Compliance, Ethics & University Policy Guardrails

Academic publishers and university libraries monitor traffic for **systematic / bulk downloading**. This tool is strictly engineered for **targeted personal research and literature review** using **legal Open Access repositories** or **authorized institutional access**, enforced by built-in guardrails:

1. **Legal Open APIs & Open Access First (Zero-Login Mode):** Supports `pnpm start open` querying **DOAJ**, **Zenodo**, **CORE**, **OpenAlex OA**, **Unpaywall**, **PhilPapers/PhilArchive**, **PhilSci-Archive**, **Ergo**, **Philosophers' Imprint**, **Open Library of Humanities (OLH)**, **JOHD**, **RDJHSS**, **JOAD**, **ADS Library**, and **ScienceOpen** without requiring any university login. Shadow libraries / piracy bypasses (e.g., Sci-Hub) are intentionally excluded.
2. **Strict Per-Domain Politeness + Anti-Bot Pacing:**
   - Crawler-level per-domain cooldown (`10–15s` with ±30% jitter) and `maxConcurrency: 1` (`src/crawler/rate-limiter.ts`).
   - Paced download mode (`pnpm start download --interval <1|5|10>` and optional `pnpm start open --interval <min>`) enforces **1, 5, or 10 minutes per paper** with ±15% human-like random jitter (`src/crawler/paced-downloader.ts`).
3. **Hard Run Caps & Dry-Run Mode:** Default `--limit` (`5` for `open` / `download`, `10` for `discover` / `crawl`) and `--dry-run` previews prevent runaway runs.
4. **Circuit Breakers & Session Guards:** Automatically trips per-domain circuit breakers on repeated `403`/`429`/CAPTCHA challenges, honors `Retry-After`, and calls `crawler.stop()` immediately on CUHK session expiry so queue state is preserved for `--resume`.
5. **Credential Hygiene:** Never stores passwords in code or `.env`. Root-anchored `.gitignore` excludes `/auth/`, `/storage/`, `/data/`, and `.env`; `auth/cuhk-state.json` is written with `chmod 0600`.
6. **Official TDM APIs Where Available:** For publishers like Elsevier (ScienceDirect/Scopus), prefer official API/TDM workflows when scaling beyond targeted lookups.

---

## 3. High-Level System Architecture

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│                    Stage 1: Discovery & Filtering (Tier 1)                  │
│  Open-Access Mode (`open`): DOAJ + Zenodo + CORE + OpenAlex OA / Curated    │
│    Sources (PhilPapers, PhilSci, Ergo, PhImp, OLH, JOHD, RDJHSS, JOAD, ADS, │
│    ScienceOpen) + Unpaywall (ZERO university account required)              │
│  Institutional Mode: OpenAlex (concepts + publisher_lineage) │ Crossref     │
│    │ Unpaywall │ CUHK LibGuides                                             │
└────────────────────────────────────┬────────────────────────────────────────┘
                                     │ Normalized Paper Candidates (DOI + URLs)
                                     ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│             Stage 2: Deduplication, Pacing & Queue Orchestration            │
│  DOI/URL Canonicalizer → Local Catalog Check → Optional 1/5/10m Pacer       │
│  Manual 1-Hop DOI Redirect Resolver → AdapterRegistry → CUHK Proxy Rewriter │
└────────────────────────────────────┬────────────────────────────────────────┘
                                     │
         ┌───────────────────────────┼───────────────────────────┐
         ▼                           ▼                           ▼
┌─────────────────┐        ┌───────────────────┐       ┌──────────────────────┐
│ Tier 1: OA HTTP │        │ Tier 2: Authed    │       │ Tier 3: Playwright   │
│ Direct fetch()  │        │ APIRequestContext │       │ Crawlee v4 + Stealth │
│ (OA PDFs /      │        │ (context.request  │       │ Click Downloads &    │
│  LibGuides)     │        │  w/ CUHK cookies) │       │ Response Interception│
└────────┬────────┘        └─────────┬─────────┘       └──────────┬───────────┘
         └───────────────────────────┼────────────────────────────┘
                                     ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│         Stage 3: Validation, Extraction, Local Search & Zotero Export       │
│  Zod Validation │ %PDF- Magic Check │ HTML→Markdown │ unpdf + needsOcr      │
│  SHA-256 │ data/catalog.jsonl │ Offline Full-Text Search │ BibTeX / CSL-JSON│
└─────────────────────────────────────────────────────────────────────────────┘
```

### Transport Escalation Policy (Per Target)

| Tier | Mechanism | When Used |
| --- | --- | --- |
| **Tier 1** | `fetch` + `cheerio` | DOAJ, Zenodo, CORE, OpenAlex, Crossref, Unpaywall, CUHK LibGuides, direct legal OA PDFs (`downloadPdfDirectHttp`). Automatically escalates to Tier 3 if raw HTTP fetch is blocked. |
| **Tier 2** | Playwright `context.request.get` | Primary strategy for authenticated PDFs once CUHK EZproxy/Shibboleth cookies are active in the browser context. |
| **Tier 3** | Crawlee v4 `PlaywrightCrawler` + `waitForEvent('download')` + `page.on('response')` | CUHK EZproxy/Shibboleth article pages, JS-rendered HTML full text, click-triggered PDFs (e.g., JSTOR terms modal), and embedded PDF viewers. |

---

## 4. Technical Design: Open-Access Multi-Database Discovery & Multi-Site Crawling

### 4.1 Zero-Login Open-Access Databases (`src/discovery/open-databases.ts`)

`pnpm start open` always forces `authMode: 'open-access-only'` so users without a university account never need `auth/cuhk-state.json` or EZproxy:

- **Native REST APIs (Keyless / Optional Key):**
  - **DOAJ (`doaj`):** `GET https://doaj.org/api/search/articles/<query>?pageSize=<N>` — extracts `bibjson` metadata, DOI, and `content_type: "pdf"` links.
  - **Zenodo (`zenodo`):** `GET https://zenodo.org/api/records?q=<query>&type=publication&access_right=open` (with `Accept: application/json`) — extracts direct `.pdf` file URLs (`files[].links.self`).
  - **CORE (`core`):** `GET https://api.core.ac.uk/v3/search/works?q=<query>` — supports optional free `CORE_API_KEY` (`Authorization: Bearer ...`) and degrades cleanly via `warnings[]` if HTTP 429 occurs without a key.
- **Curated OpenAlex Open-Access Sources (Cloudflare-Free):**
  - `openalex-oa` (`is_oa:true` + discipline concepts), `philpapers` / `philarchive` (`S4306402130`), `philsci` (`S4306401282`), `ergo` (`S2738534934`), `phimp` (`S988140095`), `olh` (`S4210212096`), `johd` (`S4210240912`), `rdjhss` (`S4210183794`), `joad` (`S4306401263`), `ads` (`S7407050729`), and `scienceopen` (`S2736351211`, `S2764464541`).
- **Aggregation & Prioritization:** `searchOpenDatabases()` queries all selected sources in parallel, isolates per-source errors into `warnings[]`, deduplicates by canonical DOI/URL while merging `oaPdfUrl` and `keywords`, enriches missing PDF links via **Unpaywall**, and sorts direct OA PDF hits first.
- **Direct OA DOIs / URLs:** `pnpm start open --dois ... --urls ...` also resolves arbitrary DOIs via Crossref + Unpaywall or crawls open pages (e.g., JSTOR Open/Free Content) strictly in `open-access-only` mode.

### 4.2 The `SiteAdapter` Interface (`src/adapters/types.ts`)

Every database or publisher implements a common contract:

```ts
export interface SiteAdapter {
    readonly id: string;                 // e.g., 'cambridge', 'oxford', 'yale', 'pdcnet', 'generic'
    readonly domains: string[];          // Canonical hostnames handled by this adapter
    readonly authStrategy: 'none' | 'ezproxy' | 'shibboleth' | 'api-key';
    readonly minDelayMs: number;         // Per-domain politeness interval (10_000–15_000 ms)

    canHandle(canonicalHost: string): boolean;
    extractMetadata(ctx: ExtractContext): Promise<Partial<PaperMetadata>>;
    findFullTextTargets(ctx: ExtractContext): Promise<FullTextTargets>;
    prepareDownload?(page: Page): Promise<void>;
    extractHtmlBody?(ctx: ExtractContext): Promise<StructuredArticleBody | null>;
}
```

### 4.3 Proxy-Aware Adapter Registry & Implemented Adapters (`src/adapters/`)

1. **Proxy-Aware Resolution (`src/adapters/registry.ts`):**  
   `extractCanonicalHost()` unwraps both CUHK gateway URLs (`?qurl=` / `?url=`) and hyphenated EZproxy hosts (`ehrafarchaeology-yale-edu.easyaccess1.lib.cuhk.edu.hk` → `ehrafarchaeology.yale.edu`) before matching an adapter, and safely accepts bare hostnames.
2. **Universal Academic Fallback (`src/adapters/generic.ts`):**  
   Extracts Highwire Press `citation_*`, Dublin Core `DC.*`, and JSON-LD `ScholarlyArticle` tags plus `.pdf` links—giving out-of-the-box coverage for **Gale ECCO/NCCO**, **EBSCO Historical Abstracts**, **Electronic Enlightenment**, **Empire Online**, **Springer**, **DBpia**, and OA repositories.
3. **Registered Adapters:**

| Adapter ID | File | Target Domains | Auth Strategy | Min Delay | Notes |
| --- | --- | --- | --- | --- | --- |
| `cambridge` | `cambridge.ts` | `cambridge.org` | `ezproxy` | `10s` | Clean `citation_pdf_url` + HTML body extraction |
| `oxford` | `oxford.ts` | `academic.oup.com` | `ezproxy` | `12s` | Bot-sensitive; conservative cadence |
| `muse` | `muse.ts` | `muse.jhu.edu` | `ezproxy` | `10s` | Humanities journals & monographs (HTML + PDF) |
| `jstor` | `jstor.ts` | `jstor.org` | `ezproxy` | `15s` | Clicks `"Accept and proceed"` terms modal; scanned backfiles flagged `needsOcr` |
| `brill-degruyter` | `brill-degruyter.ts` | `brill.com`, `degruyter.com`, `degruyterbrill.com` | `ezproxy` | `10s` | Covers Brill's Medieval Reference Library, journals & chapters |
| `sciencedirect` | `sciencedirect.ts` | `sciencedirect.com` | `shibboleth` | `12s` | Prefers direct CUHK institutional sign-in over EZproxy |
| `proquest` | `proquest.ts` | `proquest.com` | `ezproxy` | `12s` | Preserves CUHK `accountid=10371`; strips `parentSessionId` |
| `yale` | `yale.ts` | `ehrafarchaeology.yale.edu`, `ehrafworldcultures.yale.edu` | `ezproxy` | `10s` | eHRAF Archaeology & World Cultures |
| `pdcnet` | `pdcnet.ts` | `pdcnet.org` | `ezproxy` | `10s` | Philosophy Online (PDC); Cloudflare-protected (`--headed` if challenged) |
| `generic` | `generic.ts` | `*` (fallback) | `ezproxy` | `10s` | Highwire `citation_*` / `DC.*` / JSON-LD universal extractor |
| *(static)* | `cuhk-libguides.ts` | `libguides.lib.cuhk.edu.hk` | `none` | — | Direct-child `.s-lg-link-list > li` selector skips nested `.s-lg-icons` license PDFs |

### 4.4 Multi-Site Request Routing, Redirect Resolution & Deduplication

- **Manual 1-Hop DOI/Handle Redirect Resolution (`src/crawler/orchestrator.ts`):**
  - `resolveRedirectorUrl()` resolves `doi.org`, `dx.doi.org`, and `hdl.handle.net` using `redirect: 'manual'` and **stops on the first real publisher `Location` hop**.
  - *Why (live-verified fix):* Following redirects blindly without cookies causes unauthenticated bounces like PDCNet `/collection-anonymous/search` (403) and Springer `?error=cookies_not_supported&code=...`.
- **Canonical Deduplication:**
  - Normalizes DOIs to lowercase `doi:<10.xxxx/...>` keys; preserves existing non-DOI catalog `paperId` (`url:<sha256_16>`) across handle redirects to avoid duplicate rows.
  - Strips UTM/tracking params, `parentSessionId`, and Springer `error=cookies_not_supported&code=...` in `normalizeCanonicalUrl()`.
- **Crawlee v4 Integration Details (`src/crawler/orchestrator.ts` & `router.ts`):**
  - Passes `configuration: new Configuration({ purgeOnStart: !options.resume })` inside `PlaywrightCrawler` options and sets `CRAWLEE_STORAGE_DIR`.
  - Sets `blockedStatusCodes: []` so HTTP `401`/`403`/`429` responses flow into our own `handleAuthAndRateGuards()` (distinguishing Cloudflare CAPTCHA, paywalls, rate limits, and CUHK SSO) instead of Crawlee's `SessionPool` prematurely throwing `retiring session...`.
  - Uses `crawler.stop(reason)` on session expiry.
  - Uses `readSettledPageContent()` (`src/crawler/page-utils.ts`) to retry cleanly across transient navigation / meta-refresh hops (`page.content: Unable to retrieve content because the page is navigating`).

---

## 5. Technical Design: University Login & CUHK Institutional Access

### 5.1 Live-Verified CUHK Easy Access (EZproxy) Findings

| Detail | Live-Verified Behavior |
| --- | --- |
| **Working HTTPS Gateway** | **`https://easyaccess1.lib.cuhk.edu.hk/login?qurl=`** (valid TLS certificate; `https://easyaccess.lib.cuhk.edu.hk` fails TLS with `ERR_CERT_COMMON_NAME_INVALID`). |
| **`?qurl=` vs `?url=`** | Per EZproxy spec (and CUHK's official bookmarklet), `?qurl=` expects `encodeURIComponent(targetUrl)`, while `?url=` expects a raw unencoded URL. Sending an encoded URL to `?url=` bounces to `https://www.lib.cuhk.edu.hk/en/use/off-campus/`. `toCuhkEasyAccessUrl()` handles both automatically. |
| **Hyphenated Proxy Hosts** | Authenticated sessions rewrite hostnames to `www-cambridge-org.easyaccess1.lib.cuhk.edu.hk`, `ehrafarchaeology-yale-edu.easyaccess1.lib.cuhk.edu.hk`, `www-pdcnet-org.easyaccess1.lib.cuhk.edu.hk`, etc. `fromCuhkEasyAccessUrl()` reverses both gateway and hyphenated URLs. |
| **Open Repositories Excluded** | `isOpenRepositoryHost()` skips EZproxy wrapping for `figshare.com`, `arxiv.org`, `zenodo.org`, `osf.io`, `biorxiv.org`, `medrxiv.org`, `journals.plos.org`, `egusphere.copernicus.org`, `doaj.org`, `core.ac.uk`, `philarchive.org`, `philpapers.org`, `philsci-archive.pitt.edu`, `openlibhums.org`, `openhumanitiesdata.metajnl.com`, `openarchaeologydata.metajnl.com`, `archaeologydataservice.ac.uk`, `scienceopen.com`, `journals.publishing.umich.edu`, `hdl.handle.net`, `doi.org`, and `dx.doi.org`. |
| **Unconfigured EZproxy Fallback** | If CUHK EZproxy returns an "unconfigured hostname" page (`status: 'ezproxy_unconfigured'`), `router.ts` falls back cleanly to direct navigation on the canonical URL. |

### 5.2 Handling CUHK Login + 2FA Safely (`src/auth/bootstrap.ts`)

1. **`pnpm run auth:login [--publishers yale,pdcnet,proquest,sciencedirect]`** launches headed Chromium (`headless: false`), opens CUHK Easy Access plus optional publisher tabs, waits for the user to manually complete CUHK ID + password + 2FA, and writes `context.storageState()` to `auth/cuhk-state.json` (`0600`).
2. **`pnpm run auth:check`** verifies the saved session against Cambridge Core via CUHK Easy Access, confirming `ok: true, proxied: true` (e.g. `https://www-cambridge-org.easyaccess1.lib.cuhk.edu.hk/core`).
3. **Expiry & Resume:** `detectAuthState()` (`src/auth/session-guard.ts`) flags redirects to `easyaccess*/login`, `sts.cuhk.edu.hk`, `login.microsoftonline.com`, or `wayf`/`shibboleth`, stops Crawlee cleanly, and exits with code `2` so the user can re-auth and resume with `--resume`.

---

## 6. HTML, PDF, Pacing & Local Search Pipelines

### 6.1 3-Strategy PDF Acquisition & `%PDF-` Verification (`src/crawler/pdf-downloader.ts`)
1. **Strategy 1:** Playwright `page.context().request.get(pdfUrl)` (inherits CUHK cookies cleanly; zero PDF viewer plugin overhead).
2. **Strategy 2:** Click-triggered `page.waitForEvent('download')` (handles terms modals like JSTOR via `adapter.prepareDownload`).
3. **Strategy 3:** Network response interception (`page.on('response')`) capturing `application/pdf` and `application/octet-stream` payloads with polling up to `3.5s` for JS viewers (e.g., PDF.js / DBpia).
4. **Mandatory Verification:** `isValidPdfBuffer()` verifies `%PDF-` magic bytes (`0x25 0x50 0x44 0x46 0x2D`) and minimum size (`>= 1024 B`), rejecting HTML paywall/login pages disguised with HTTP `200`, and computes SHA-256 checksums.

### 6.2 HTML Full-Text & PDF Text Extraction (`src/extractors/`)
- `html-article.ts`: Preserves `fulltext.html`, extracts title, abstract, hierarchical sections, footnotes, and references, and writes clean Markdown (`fulltext.md`).
- `pdf-text.ts`: Extracts text (`fulltext.txt`) and `pageCount` via `unpdf`; flags scanned backfile PDFs (`extractedChars / pageCount < 200`) with `needsOcr: true`.

### 6.3 Paced Anti-Bot Downloader (`src/crawler/paced-downloader.ts`)
- Orchestrates `pnpm start download` across specific **publishers** (`PUBLISHER_PRESETS` + dynamic OpenAlex `/publishers` lookup), **disciplines** (`DISCIPLINE_CONCEPT_IDS`), and **keywords**.
- Executes downloads one paper at a time with `--interval` of **1, 5, or 10 minutes** (or custom minutes) and **±15% human-like jitter** (`computePacedDelayMs`).
- Skips already-downloaded PDFs without sleeping, tracks `totalDurationMs`, `activeDownloadMs`, `totalWaitMs`, `avgPerPaperMs`, and per-paper timing/status, and supports instant `Ctrl+C` (`AbortSignal`) cancellation via `interruptibleSleep()`.

### 6.4 Local Downloaded Library Search (`src/storage/search.ts`)
- Powers `pnpm start search` offline across `data/catalog.jsonl` and local `fulltext.txt` / `fulltext.md`.
- Supports diacritic-insensitive matching (`NFD` folding: `phronesis` → `Phronēsis`), quoted phrase tokenization, AND/OR (`--any`) logic, subject/discipline filtering (`--subject`, `--list-subjects`), weighted field ranking (`discipline > title > keywords > abstract > venue/author > fulltext`), context snippet extraction (`±110` chars), and `--json` output.

---

## 7. Data Schemas & Storage Design

### 7.1 Core Zod v4 Schemas (`src/schemas.ts`)
- **`SearchQuerySchema`** — `discipline`, `disciplines?`, `publishers?`, `terms`, `yearFrom?`, `yearTo?`, `openAccessOnly`, `maxResults`
- **`PaperMetadataSchema`** — `id`, `doi?`, `title`, `authors`, `year?`, `publishedDate?`, `venue?`, `volume?`, `issue?`, `pages?`, `publisher?`, `abstract?`, `keywords`, `discipline?`, `canonicalUrl`, `sourceDatabase`, `oaPdfUrl?`, `pdfUrl?`, `htmlFullTextUrl?`, `citationCount?`, `referencedDois`, `openalexId?`, `scrapedAt`
- **`ArtifactRecordSchema`** — `paperId`, `format: 'pdf' | 'html'`, `filePath`, `sha256`, `byteSize`, `pageCount?`, `needsOcr`, `extractedTextPath?`, `markdownPath?`, `downloadedAt`, `authModeUsed`
- **`CatalogEntrySchema`**, **`StructuredArticleBodySchema`**, **`CrawlUserDataSchema`**, **`LibGuideDatabaseSchema`**

### 7.2 Workspace Layout

```text
human-hub-research-paper/
├── CONTEXT.md                     # This architecture & technical reference
├── README.md                      # User guide, zero-login OA guide, publisher cookbook & CLI docs
├── .env.example                   # Config template (.env is gitignored; includes optional CORE_API_KEY)
├── auth/                          # [GITIGNORED] Playwright storageState (cuhk-state.json, 0600)
├── storage/                       # [GITIGNORED] Crawlee RequestQueues, Datasets, KeyValueStores
├── data/                          # [GITIGNORED] Local paper corpus & exports
│   ├── catalog.jsonl              # Master deduplicated JSONL document store
│   ├── cuhk-libguides-databases.json
│   ├── exports/                   # library.bib & library.csl.json (Zotero)
│   └── papers/<year>/<slug>/      # metadata.json, paper.pdf, fulltext.txt, fulltext.html, fulltext.md
├── src/
│   ├── main.ts                    # CLI: open, download, discover, crawl, search, libguides, auth, extract, export, adapters
│   ├── config.ts                  # Zero-dependency .env loader & defaults (including optional CORE_API_KEY)
│   ├── schemas.ts                 # Zod v4 schemas + normalizeDoi / buildPaperId / sanitizeSlug
│   ├── auth/
│   │   ├── bootstrap.ts           # Headed CUHK 2FA login, storageState saver, auth:check
│   │   ├── proxy-url.ts           # CUHK ?qurl= / ?url= rewriter, hyphenated host unwrapper, OA host exclusion, URL normalizer
│   │   └── session-guard.ts       # SSO redirect, ezproxy_unconfigured, CAPTCHA, rate-limit & paywall detector
│   ├── discovery/
│   │   ├── open-databases.ts      # Zero-login multi-source open-access client (DOAJ, Zenodo, CORE, OpenAlex OA, PhilPapers, PhilSci, Ergo, PhImp, OLH, JOHD, RDJHSS, JOAD, ADS, ScienceOpen)
│   │   ├── openalex.ts            # OpenAlex Works + publisher_lineage + discipline concepts + citation chaining
│   │   ├── crossref.ts            # Crossref DOI metadata resolver
│   │   └── unpaywall.ts           # Legal OA PDF lookup client
│   ├── adapters/
│   │   ├── types.ts               # SiteAdapter contract
│   │   ├── registry.ts            # Proxy-aware adapter registry
│   │   ├── generic.ts             # Universal citation_* / DC.* / JSON-LD fallback
│   │   ├── cuhk-libguides.ts      # Cheerio scraper for CUHK LibGuides
│   │   ├── cambridge.ts           # Cambridge Core
│   │   ├── oxford.ts              # Oxford Academic
│   │   ├── muse.ts                # Project MUSE
│   │   ├── jstor.ts               # JSTOR (terms modal + scanned PDF handling)
│   │   ├── brill-degruyter.ts     # Brill & De Gruyter
│   │   ├── sciencedirect.ts       # ScienceDirect (Shibboleth)
│   │   ├── proquest.ts            # ProQuest / Philosopher's Index (accountid=10371)
│   │   ├── yale.ts                # eHRAF Archaeology & World Cultures
│   │   └── pdcnet.ts              # Philosophy Online (PDC)
│   ├── crawler/
│   │   ├── orchestrator.ts        # Tier 1 -> Tier 3 Crawlee v4 pipeline & 1-hop DOI resolver
│   │   ├── router.ts              # Typed Crawlee router & auth/rate guards
│   │   ├── page-utils.ts          # Settled DOM reader across client-side/meta-refresh redirects
│   │   ├── rate-limiter.ts        # Per-domain cooldown, jitter, Retry-After & circuit breaker
│   │   ├── pdf-downloader.ts      # Direct OA HTTP + 3-strategy Playwright PDF acquirer & verifier
│   │   └── paced-downloader.ts    # 1 / 5 / 10 min anti-bot paced downloader & timing telemetry
│   ├── extractors/
│   │   ├── html-article.ts        # HTML full-text + footnotes + bibliography -> Markdown
│   │   └── pdf-text.ts            # unpdf text extraction & needsOcr heuristic
│   └── storage/
│       ├── repository.ts          # Atomic writes, SHA-256 hashing, catalog.jsonl repository
│       ├── search.ts              # Offline accent-insensitive metadata + full-text search & subject summary
│       └── exporters.ts           # BibTeX (.bib) & CSL-JSON (.csl.json) Zotero exporters
└── tests/
    ├── schemas.test.ts            # DOI/ID normalization, Zod validation, OpenAlex mapping
    ├── proxy-url.test.ts          # CUHK proxy round-trip, 1-hop DOI resolution, session guard, page settling
    ├── adapters.test.ts           # Proxy-aware adapter resolution, Cambridge fixture, LibGuides nested icon filtering
    ├── extractors-storage.test.ts # %PDF- verification, HTML->MD, rate limiter, repository, local full-text search
    ├── paced-download.test.ts     # OpenAlex publisher/discipline filters, 1/5/10m jitter, timing & cancellation
    └── open-databases.test.ts     # DOAJ, Zenodo, CORE, PhilPapers/OpenAlex OA, deduplication, Unpaywall, OA host exclusion
```

---

## 8. Implementation Status & Verification

All phases plus zero-login open-access multi-database downloads, paced anti-bot downloading, and local full-text search are complete:

- **Build:** `pnpm run build` (`tsc --noEmit && tsc`) — passes with 0 errors.
- **Automated Tests:** `pnpm test` — **30/30 unit & fixture tests passing**.
- **Live Verifications Completed:**
  - `AUTH_STATE_PATH=/tmp/nonexistent-cuhk-state.json pnpm start open --query "Aristotle phronesis" --discipline philosophy --sources zenodo --limit 1` → verified real `%PDF-` download & extraction in `3.5s` (`pdfsDownloaded: 1, errors: 0`) with **zero CUHK credentials or cookies**.
  - `pnpm start open --list-sources` & `--dry-run` across `doaj,zenodo,philpapers,ergo` → returned direct OA PDFs from Zenodo, DOAJ, and Ergo while isolating transient per-source errors cleanly.
  - `pnpm run auth:check` → `ok: true, proxied: true` on `https://www-cambridge-org.easyaccess1.lib.cuhk.edu.hk/core`.
  - `pnpm start discover` & `pnpm start libguides` → verified OpenAlex, Unpaywall, and CUHK LibGuides (`68` entries across 4 default guides; `14` on `west_his_civil`).
  - `pnpm start crawl --from-catalog --auth-mode ezproxy --resume` → downloaded verified paywalled Springer PDFs + HTML/Markdown through CUHK Easy Access.
  - `pnpm start download --publishers cambridge,springer --discipline history --keywords "Late Bronze Age,Mediterranean" --interval 5 --limit 3 --dry-run` → filtered OpenAlex by publisher & discipline, skipped already-downloaded PDF, and computed ETA.
  - `pnpm start search --list-subjects` & keyword/subject queries → verified offline full-text + accent-folded search against downloaded library.

---

## 9. Future Roadmap (Web UI & Scaling)

When moving from CLI to a web application:
1. **Keep PDFs on filesystem / object storage (S3/R2)** — never embed PDF binaries inside JSON/NoSQL files.
2. **Temp Web Development Search Backend:**
   - **Pure NoSQL JSON option (`< 2,000` papers):** Compile `data/catalog.jsonl` + extracted text into a pre-built **MiniSearch** inverted index JSON file loaded once on startup (zero DB server, migrates 1:1 to MongoDB/Firestore).
   - **Single-file full-text DB option (`100` – `100,000+` papers):** Export into a single **SQLite + FTS5** file (`data/library.db` via Node 22 built-in `node:sqlite` or `better-sqlite3`) storing NoSQL JSON metadata alongside BM25 full-text indexes and safe concurrent reads/writes.
3. **Production Scaling:** Migrate `CatalogEntry` JSON documents directly to **MongoDB** or **PostgreSQL (`JSONB` + `tsvector`)** / **Meilisearch** for typo-tolerant faceted web search.
