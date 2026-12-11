# CONTEXT.md — Academic Research Paper Crawler & Scraper Plan

> **Project:** `human-hub-research-paper`  
<<<<<<< HEAD
> **Domain Focus:** Archaeology, History, Philosophy, and Humanities research papers  
> **Goal:** Design and build a modular, responsible TypeScript crawling and scraping tool to discover, authenticate, and collect HTML & PDF academic papers across multiple scholarly sites and CUHK-subscribed databases—while serving as a structured engineering project for learning modern web scraping.
=======
> **Status:** Implemented & verified (`pnpm run build` + `pnpm test`: 30/30 passing; CUHK Easy Access & zero-login Open-Access downloads live-verified)  
> **Domain Focus:** Archaeology, History, Philosophy, and Humanities research papers  
> **Goal:** Modular, responsible TypeScript CLI tool to discover, download from **free open-access research databases (no university login required)** or **university-subscribed databases (CUHK Easy Access + 2FA)**, pace-download, crawl, search, and extract HTML & PDF academic papers.
>>>>>>> 3ecc517 (feat: add open databases; openalex throttle 429 to crossref api)

---

## 1. Existing Workspace & Reference Context

<<<<<<< HEAD
- **Runtime & Toolchain** (from [`package.json`](package.json) & [`tsconfig.json`](tsconfig.json)):
  - Node.js ESM (`"type": "module"`), TypeScript (`ES2023`, `NodeNext`, `strict: true`), `pnpm@12.28.0`
  - Installed core libraries: `crawlee` (`^4.0.0`), `playwright` (`^1.65.2`), `zod` (`^4.6.7`), `tsx` (`^4.23.15`)
  - Planned supporting libraries (added per phase):
    - `cheerio` — lightweight static HTML DOM parsing
    - `unpdf` or `pdfjs-dist` — local PDF text extraction & page inspection
    - `better-sqlite3` (optional, Phase 5) — local paper catalog & deduplication index
- **Project Documentation:**
  - [`doc/README.md`](doc/README.md) — Scraping escalation ladder (Hidden APIs → Static HTML → Playwright Network Interception → Crawlee Orchestration) and TypeScript/Crawlee/Playwright/Zod baseline patterns.
  - [`doc/target_sites_database.md`](doc/target_sites_database.md) — CUHK institutional access setup (Easy Access, LibKey Nomad, Google Scholar Library Links, Shibboleth/Direct Institutional Sign-in), CUHK LibGuides, and core target databases (OpenAlex, JSTOR, Project MUSE, Cambridge Core, Oxford Academic, Brill, De Gruyter, ScienceDirect/Scopus).
=======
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
>>>>>>> 3ecc517 (feat: add open databases; openalex throttle 429 to crossref api)

---

## 2. Compliance, Ethics & University Policy Guardrails

<<<<<<< HEAD
Academic publishers and university libraries actively monitor traffic for **systematic / bulk downloading**. Violating publisher Terms of Service can suspend a student's library account or temporarily trigger IP-range blocks against the university's proxy.

This tool is strictly designed for **targeted personal graduate research and literature review**, enforced by built-in technical guardrails:

1. **Open APIs & Open Access First:** Always query open bibliographic APIs (OpenAlex, Crossref, Unpaywall) for search, filtering, and citation chaining before touching publisher websites. Prefer legal Open Access (OA) PDFs whenever available.
2. **Strict Per-Domain Rate Limiting:** Default to `1 request / 8–15 seconds` per authenticated publisher host with random jitter (`±30%`) and `maxConcurrency: 1` per publisher domain.
3. **Hard Run Caps:** Require explicit `--limit <N>` (default small, e.g., `10` papers per run) to prevent accidental runaway crawls.
4. **Circuit Breakers:** Automatically pause/abort a domain on HTTP `403`, `429`, CAPTCHA challenges, or repeated SSO login redirects; always honor `Retry-After` headers.
5. **Credential Hygiene:** Never commit passwords, session cookies, or Playwright `storageState` files. All auth artifacts (`auth/`), Crawlee queues (`storage/`), and downloaded papers (`data/`) must be gitignored.
6. **Official TDM APIs Where Available:** For publishers like Elsevier (ScienceDirect/Scopus), prefer their official Text & Data Mining (TDM) / API key workflow when scaling beyond small manual lookups.
=======
Academic publishers and university libraries monitor traffic for **systematic / bulk downloading**. This tool is strictly engineered for **targeted personal research and literature review** using **legal Open Access repositories** or **authorized institutional access**, enforced by built-in guardrails:

1. **Legal Open APIs & Open Access First (Zero-Login Mode):** Supports `pnpm start open` querying **DOAJ**, **Zenodo**, **CORE**, **OpenAlex OA**, **Unpaywall**, **PhilPapers/PhilArchive**, **PhilSci-Archive**, **Ergo**, **Philosophers' Imprint**, **Open Library of Humanities (OLH)**, **JOHD**, **RDJHSS**, **JOAD**, **ADS Library**, and **ScienceOpen** without requiring any university login. Shadow libraries / piracy bypasses (e.g., Sci-Hub) are intentionally excluded.
2. **Strict Per-Domain Politeness + Anti-Bot Pacing:**
   - Crawler-level per-domain cooldown (`10–15s` with ±30% jitter) and `maxConcurrency: 1` (`src/crawler/rate-limiter.ts`).
   - Paced download mode (`pnpm start download --interval <1|5|10>` and optional `pnpm start open --interval <min>`) enforces **1, 5, or 10 minutes per paper** with ±15% human-like random jitter (`src/crawler/paced-downloader.ts`).
3. **Hard Run Caps & Dry-Run Mode:** Default `--limit` (`5` for `open` / `download`, `10` for `discover` / `crawl`) and `--dry-run` previews prevent runaway runs.
4. **Circuit Breakers & Session Guards:** Automatically trips per-domain circuit breakers on repeated `403`/`429`/CAPTCHA challenges, honors `Retry-After`, and calls `crawler.stop()` immediately on CUHK session expiry so queue state is preserved for `--resume`.
5. **Credential Hygiene:** Never stores passwords in code or `.env`. Root-anchored `.gitignore` excludes `/auth/`, `/storage/`, `/data/`, and `.env`; `auth/cuhk-state.json` is written with `chmod 0600`.
6. **Official TDM APIs Where Available:** For publishers like Elsevier (ScienceDirect/Scopus), prefer official API/TDM workflows when scaling beyond targeted lookups.
>>>>>>> 3ecc517 (feat: add open databases; openalex throttle 429 to crossref api)

---

## 3. High-Level System Architecture

Following the engineering escalation ladder in [`doc/README.md`](doc/README.md), we separate **Discovery (cheap API/HTTP)** from **Full-Text Acquisition (adapter-driven HTTP or authenticated Playwright)**:

```text
<<<<<<< HEAD
┌─────────────────────────────────────────────────────────────────────────┐
│                        Stage 1: Discovery & Query                       │
│  OpenAlex API │ Crossref API │ Unpaywall API │ CUHK LibGuides / Primo   │
│         (Pure HTTP / JSON / Cheerio — fast, zero browser overhead)      │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ Normalized Paper Candidates (DOI + URLs)
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                  Stage 2: Deduplication & Queue Router                  │
│   DOI Canonicalizer → Local Catalog Check → Crawlee RequestQueue        │
│   Routes each task to an Adapter + Auth Mode + Per-Domain Rate Limiter  │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │
        ┌───────────────────────┼───────────────────────┐
        ▼                       ▼                       ▼
┌───────────────┐      ┌─────────────────┐     ┌─────────────────────────┐
│ Tier 1: OA    │      │ Tier 2: Authed  │     │ Tier 3: Playwright      │
│ Direct HTTP   │      │ Request Context │     │ Browser + Interception  │
│ (fetch/Cheerio│      │ (Shared Cookies)│     │ (EZproxy / Shibboleth / │
│  OA PDFs)     │      │                 │     │  JS-rendered HTML & PDF)│
└───────┬───────┘      └────────┬────────┘     └────────────┬────────────┘
        └───────────────────────┼───────────────────────────┘
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│               Stage 3: Validation, Extraction & Storage                 │
│  Zod Validation │ PDF Magic-Byte Check │ HTML→Markdown │ SHA-256 Hash   │
│  OCR Detection  │ data/papers/<slug>/  │ BibTeX / CSL-JSON (Zotero)     │
└─────────────────────────────────────────────────────────────────────────┘
=======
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
>>>>>>> 3ecc517 (feat: add open databases; openalex throttle 429 to crossref api)
```

### Transport Escalation Policy (Per Target)

| Tier | Mechanism | When to Use |
| --- | --- | --- |
<<<<<<< HEAD
| **Tier 1** | `fetch` / Crawlee `HttpCrawler` / `CheerioCrawler` | OpenAlex, Crossref, Unpaywall, CUHK LibGuides (``), static OA landing pages, direct OA PDFs |
| **Tier 2** | Playwright `APIRequestContext` (`context.request`) | Authenticated PDF downloads once session cookies are already established in the browser context |
| **Tier 3** | Crawlee `PlaywrightCrawler` + `page.on('response')` / `download` | CUHK Easy Access & Shibboleth SSO flows, JS-rendered full-text HTML articles, dynamic download buttons, XHR-backed discovery portals (e.g., LibrarySearch / Primo VE) |
=======
| **Tier 1** | `fetch` + `cheerio` | DOAJ, Zenodo, CORE, OpenAlex, Crossref, Unpaywall, CUHK LibGuides, direct legal OA PDFs (`downloadPdfDirectHttp`). Automatically escalates to Tier 3 if raw HTTP fetch is blocked. |
| **Tier 2** | Playwright `context.request.get` | Primary strategy for authenticated PDFs once CUHK EZproxy/Shibboleth cookies are active in the browser context. |
| **Tier 3** | Crawlee v4 `PlaywrightCrawler` + `waitForEvent('download')` + `page.on('response')` | CUHK EZproxy/Shibboleth article pages, JS-rendered HTML full text, click-triggered PDFs (e.g., JSTOR terms modal), and embedded PDF viewers. |
>>>>>>> 3ecc517 (feat: add open databases; openalex throttle 429 to crossref api)

---

## 4. Technical Design: Open-Access Multi-Database Discovery & Multi-Site Crawling

<<<<<<< HEAD
Scraping multiple academic platforms fails quickly if site logic is mixed into one handler. We use a **Registry + Site Adapter** architecture on top of Crawlee's typed Router.
=======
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
>>>>>>> 3ecc517 (feat: add open databases; openalex throttle 429 to crossref api)

### 4.1 The `SiteAdapter` Interface

Every database or publisher implements a common contract (`src/adapters/types.ts`):

```ts
export interface SiteAdapter {
    readonly id: string;                 // e.g., 'cambridge', 'oxford', 'jstor', 'generic'
    readonly domains: string[];          // Canonical hostnames handled by this adapter
    readonly authStrategy: 'none' | 'ezproxy' | 'shibboleth' | 'api-key';
    readonly minDelayMs: number;         // Per-domain politeness interval (e.g., 10_000)

    canHandle(url: URL): boolean;
    extractMetadata(ctx: ExtractContext): Promise<Partial<PaperMetadata>>;
    findFullTextTargets(ctx: ExtractContext): Promise<{
        pdfUrl?: string;
        htmlFullTextUrl?: string;
        requiresBrowserClick?: boolean;
    }>;
    downloadPdf?(ctx: PlaywrightContext, outputPath: string): Promise<DownloadResult>;
    extractHtmlBody?(ctx: ExtractContext): Promise<StructuredArticleBody | null>;
}
```

<<<<<<< HEAD
### 4.2 Adapter Registry & Generic Academic Fallback
=======
### 4.3 Proxy-Aware Adapter Registry & Implemented Adapters (`src/adapters/`)
>>>>>>> 3ecc517 (feat: add open databases; openalex throttle 429 to crossref api)

1. **Hostname Matching (Proxy-Aware):**  
   When URLs are routed through CUHK Easy Access (e.g., `www-cambridge-org.easyaccess1.lib.cuhk.edu.hk`), the registry normalizes the proxied hostname back to its canonical domain (`www.cambridge.org`) before selecting an adapter.
2. **Universal Academic Meta Tag Parser (`src/adapters/generic.ts`):**  
   Nearly all scholarly publishers embed standardized tags in `<head>` for Google Scholar indexing. The generic adapter extracts these first, so new journals work out of the box with minimal custom code:
   - **Highwire Press tags:** `meta[name="citation_title"]`, `citation_author`, `citation_doi`, `citation_publication_date`, `citation_journal_title`, `citation_pdf_url`, `citation_fulltext_html_url`
   - **Dublin Core tags:** `meta[name^="DC."]`
   - **JSON-LD:** `<script type="application/ld+json">` with `@type: "ScholarlyArticle"`
3. **Planned Publisher Adapters:**

<<<<<<< HEAD
| Adapter | Target Domains | Primary Role | Technical Notes |
| --- | --- | --- | --- |
| `openalex` | `api.openalex.org` | Discovery & citation chaining | Free REST JSON; filter by concept/topic, year, OA status; returns DOIs + `cited_by` |
| `cuhk-libguides` | `libguides.lib.cuhk.edu.hk` | Database directory discovery | Static HTML; parse with Cheerio (`az.php?s=48240` & subject guides) |
| `cuhk-librarysearch` | `lib.cuhk.edu.hk` (Primo VE) | Institutional catalog lookup | Inspect Network tab for Primo REST JSON (`primaws/rest/pub/pnxs`) via XHR interception |
| `cambridge` | `cambridge.org` | Full-text HTML & PDF (*Antiquity*, etc.) | Clean `citation_pdf_url`; supports EZproxy & Shibboleth |
| `oxford` | `academic.oup.com` | Full-text HTML & PDF (*Past & Present*, Handbooks) | Bot-sensitive; keep slow cadence; PDF button often triggers signed redirect |
| `muse` | `muse.jhu.edu` | Humanities journals & monographs | Consistent HTML full-text & PDF links; works well with EZproxy |
| `jstor` | `jstor.org` | Backfiles (Classics, History, Anthropology) | Strict anti-bot & terms modal; often image-scanned PDFs (`needsOcr`); strict low volume |
| `brill` / `degruyter` | `brill.com`, `degruyter.com` | Ancient Near East, Classics, Philosophy | Chapter-level & article-level PDFs; watch for book vs. journal URL structures |
| `sciencedirect` | `sciencedirect.com` | Archaeological science, aDNA, radiocarbon | Prefer Elsevier API/TDM where possible; otherwise direct CUHK institutional SSO |
| `generic` | `*` (fallback) | Any unmapped publisher / OA repo | Extracts `citation_*` / `DC.*` / JSON-LD metadata and `citation_pdf_url` |

### 4.3 Multi-Site Request Routing, Deduplication & Rate Limiting
=======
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
>>>>>>> 3ecc517 (feat: add open databases; openalex throttle 429 to crossref api)

- **Crawlee Typed Router (`createPlaywrightRouter`):**
  Define explicit request labels validated by Zod schemas:
  - `DISCOVERY_PAGE` — parse search results or LibGuide lists and enqueue candidate article URLs
  - `ARTICLE_PAGE` — extract normalized metadata, check if already downloaded, locate HTML/PDF full-text links
  - `PDF_ACQUIRE` — fetch or download PDF binary and validate integrity
  - `HTML_FULLTEXT` — capture clean article body, footnotes, and bibliography
- **Canonical Deduplication (`uniqueKey`):**
  - Normalize DOIs (`10.1017/s0003598x...` lowercase, no URL prefix).
  - Key Crawlee requests by `doi:<normalized_doi>` (or normalized canonical URL without UTM/proxy params) so papers found across OpenAlex, Google Scholar, and LibrarySearch are processed once.
  - Check local catalog (`data/catalog.jsonl` or SQLite) before enqueuing to skip papers already downloaded in prior runs.
- **Per-Domain Politeness Scheduler:**
  - Crawlee's global `maxConcurrency` does not prevent hitting a single host too fast when crawling one site.
  - Maintain a `Map<domain, number>` (`nextAllowedTimestamp`) inside a pre-navigation hook so each canonical host enforces its adapter's `minDelayMs` + random jitter before proceeding.

---

## 5. Technical Design: University Login & CUHK Institutional Access

Accessing paywalled university databases cleanly is the hardest engineering piece of this project because university logins use **SSO + 2FA (MFA)** and two different institutional federation protocols.

<<<<<<< HEAD
### 5.1 How CUHK Institutional Access Works Under the Hood
=======
| Detail | Live-Verified Behavior |
| --- | --- |
| **Working HTTPS Gateway** | **`https://easyaccess1.lib.cuhk.edu.hk/login?qurl=`** (valid TLS certificate; `https://easyaccess.lib.cuhk.edu.hk` fails TLS with `ERR_CERT_COMMON_NAME_INVALID`). |
| **`?qurl=` vs `?url=`** | Per EZproxy spec (and CUHK's official bookmarklet), `?qurl=` expects `encodeURIComponent(targetUrl)`, while `?url=` expects a raw unencoded URL. Sending an encoded URL to `?url=` bounces to `https://www.lib.cuhk.edu.hk/en/use/off-campus/`. `toCuhkEasyAccessUrl()` handles both automatically. |
| **Hyphenated Proxy Hosts** | Authenticated sessions rewrite hostnames to `www-cambridge-org.easyaccess1.lib.cuhk.edu.hk`, `ehrafarchaeology-yale-edu.easyaccess1.lib.cuhk.edu.hk`, `www-pdcnet-org.easyaccess1.lib.cuhk.edu.hk`, etc. `fromCuhkEasyAccessUrl()` reverses both gateway and hyphenated URLs. |
| **Open Repositories Excluded** | `isOpenRepositoryHost()` skips EZproxy wrapping for `figshare.com`, `arxiv.org`, `zenodo.org`, `osf.io`, `biorxiv.org`, `medrxiv.org`, `journals.plos.org`, `egusphere.copernicus.org`, `doaj.org`, `core.ac.uk`, `philarchive.org`, `philpapers.org`, `philsci-archive.pitt.edu`, `openlibhums.org`, `openhumanitiesdata.metajnl.com`, `openarchaeologydata.metajnl.com`, `archaeologydataservice.ac.uk`, `scienceopen.com`, `journals.publishing.umich.edu`, `hdl.handle.net`, `doi.org`, and `dx.doi.org`. |
| **Unconfigured EZproxy Fallback** | If CUHK EZproxy returns an "unconfigured hostname" page (`status: 'ezproxy_unconfigured'`), `router.ts` falls back cleanly to direct navigation on the canonical URL. |
>>>>>>> 3ecc517 (feat: add open databases; openalex throttle 429 to crossref api)

| Access Method | How It Works Technically | Cookie Scope | Best Use Case |
| --- | --- | --- | --- |
| **1. CUHK Easy Access (EZproxy)** | Rewrites target URLs through CUHK's proxy gateway (e.g., `https://easyaccess.lib.cuhk.edu.hk/login?url=<encoded_target>` → redirects to rewritten host like `www-cambridge-org.easyaccess1.lib.cuhk.edu.hk`). | **Shared across proxied databases** under `*.easyaccess*.lib.cuhk.edu.hk`. Authenticate once, access many subscribed publishers. | **Primary default** for multi-site crawling (Cambridge, Oxford, MUSE, Brill, De Gruyter, JSTOR). |
| **2. Direct Institutional Login (Shibboleth / SAML 2.0)** | Visit canonical publisher URL → click *Sign in via Institution* → select *The Chinese University of Hong Kong* → redirect to CUHK Identity Provider (IdP) → SAML assertion returned to publisher. | **Per-publisher domain** (each publisher sets its own session cookie, though CUHK IdP cookie may auto-complete subsequent SAML handshakes). | Publishers that prefer direct SAML (e.g., ScienceDirect / Scopus) or break under URL-rewriting proxies. |
| **3. Campus Network / CUHK VPN** | Traffic originates from CUHK IP ranges; publishers recognize institution automatically via IP authentication. | IP-based (no proxy URL rewriting needed). | Simplest runtime mode when running on campus or over CUHK VPN. |

### 5.2 Handling CUHK Login + 2FA Safely (Human-in-the-Loop Session Bootstrap)

**Engineering Rule:** Never hardcode CUHK credentials or attempt to automate/bypass 2FA. Instead, decouple **authentication** from **crawling** using Playwright's persistent session state:

1. **Interactive Auth Command (`pnpm run auth:login`):**
   - Launches Chromium in **headed mode** (`headless: false`) using a dedicated local browser profile (`auth/browser-profile/`) or exports `storageState` to `auth/cuhk-state.json`.
   - Opens the CUHK Easy Access portal (e.g., `https://lib.cuhk.edu.hk` / Easy Access login entry) and optional `--publishers` tabs for Shibboleth targets.
   - Waits for the user to manually enter their CUHK ID, password, and approve **2FA** on their device.
   - Polls until the browser lands on an authenticated library/publisher page (no longer on `login.microsoftonline.com`, `sts.cuhk.edu.hk`, or `easyaccess*.lib.cuhk.edu.hk/login`).
   - Saves cookies + localStorage (`context.storageState({ path: 'auth/cuhk-state.json' })`) with `0600` file permissions and closes cleanly.

2. **Reusing the Authenticated Session in Crawlee:**
   - Configure `AUTH_MODE` via environment/CLI: `open-access-only | ezproxy | shibboleth | campus-vpn`.
   - When `AUTH_MODE` requires cookies, pass `storageState: './auth/cuhk-state.json'` into Playwright browser contexts (via Crawlee `browserPoolOptions.prePageCreateHooks` / `contextOptions`) or use a persistent user data directory (`usePersistentContext` / `launchPersistentContext`).
   - **Important Concurrency Detail:** Keep `maxConcurrency: 1` (or `2` across *different* domains) when sharing one institutional session so parallel requests do not trigger concurrent session invalidation or look like automated account sharing.

3. **URL Proxy Rewriter (`src/auth/proxy-url.ts`):**
   - Keeps canonical URLs clean in metadata and deduplication keys, while rewriting outbound navigation URLs when `AUTH_MODE=ezproxy`:
     ```ts
     export function toCuhkEasyAccessUrl(canonicalUrl: string, proxyPrefix: string): string {
         // e.g., proxyPrefix = 'https://easyaccess.lib.cuhk.edu.hk/login?url='
         return `${proxyPrefix}${encodeURIComponent(canonicalUrl)}`;
     }
     ```
   - Also provides `fromCuhkEasyAccessUrl(proxiedUrl)` to recover canonical publisher hostnames for adapter routing and clean metadata output.

4. **Session Expiry Detection & Graceful Pause/Resume:**
   - University SSO and EZproxy sessions expire after inactivity or fixed TTLs (typically 2–8 hours).
   - Every Playwright response passes through `detectAuthState(page, response)`:
     - Checks if final URL redirected to known login/IdP hosts (`easyaccess*/login`, `sts.cuhk.edu.hk`, `login.microsoftonline.com`, `wayf`, `shibboleth`).
     - Checks for paywall fallback markers on expected-subscribed domains (e.g., `"Access through your institution"`, `"Purchase PDF"` without an active download link).
   - **On Expiry:**
     1. Re-enqueue the current request back into Crawlee's persistent `RequestQueue` (do not mark failed permanently).
     2. Call `crawler.autoscaledPool?.abort()` to stop gracefully without losing queue state (`purgeOnStart: false` for resumable runs).
     3. Exit with a clear message instructing the user to run `pnpm run auth:login` and then `pnpm start --resume`.

---

## 6. HTML & PDF Acquisition and Extraction Pipeline

### 6.1 Downloading PDFs Reliably (Handling All 3 Web Patterns)

Academic sites serve PDFs in three distinct ways; the acquisition layer handles all of them cleanly:

1. **Direct Authenticated HTTP Fetch via Playwright `APIRequestContext` (Preferred):**
   - Once an adapter locates `pdfUrl` (e.g., from `citation_pdf_url` or DOM link), call `page.context().request.get(pdfUrl, { headers: { Referer: page.url() } })`.
   - *Why:* Automatically inherits all browser cookies (EZproxy/Shibboleth) and user-agent headers without triggering Chromium's PDF viewer plugin.
2. **Browser Download Event (`Content-Disposition: attachment`):**
   - When a publisher requires clicking a JS button (or accepting a terms modal like JSTOR):
     ```ts
     const [download] = await Promise.all([
         page.waitForEvent('download', { timeout: 30_000 }),
         pdfButton.click(),
     ]);
     await download.saveAs(outputPath);
     ```
3. **Network Response Interception (Signed Redirects / Embedded Viewers):**
   - Attach `page.on('response')` before navigating to the PDF viewer URL and capture the response whose `content-type` includes `application/pdf`, reading `await response.body()`.

### 6.2 Mandatory PDF Integrity Verification

Never trust HTTP `200 OK` alone—paywalls and expired proxies frequently return an **HTML login page with HTTP 200** at a `.pdf` URL!

- Check the first 5 bytes of the buffer equal `%PDF-` (`0x25 0x50 0x44 0x46 0x2D`).
- Reject files below a minimum sanity threshold (e.g., `< 5 KB`) unless verified.
- Compute `sha256` hash for deduplication and integrity verification.

### 6.3 Scraping HTML Full-Text Papers

Many modern journals (Cambridge Core, Oxford Academic, Project MUSE, ScienceDirect) provide clean HTML full text that is superior to PDFs for structured parsing:

- Preserve a raw snapshot (`fulltext.html`) for reproducibility.
- Extract structured fields:
  - Title, Authors & Affiliations, Abstract, Keywords
  - Ordered Section Hierarchy (`h2`/`h3` + paragraphs)
  - **Footnotes / Endnotes** (essential in Archaeology, History, and Philosophy)
  - **References / Bibliography** (enables local citation graph building)
- Convert cleaned article body to Markdown (`fulltext.md`) for easy reading, full-text search, or downstream analysis.

### 6.4 PDF Text Extraction & Scanned-PDF Detection

- Run `unpdf` / `pdfjs-dist` to extract text (`fulltext.txt`) and `pageCount`.
- Older History & Archaeology papers (especially on JSTOR) are often **scanned image PDFs** with missing or poor text layers.
- Heuristic: if `extractedChars / pageCount < 200`, flag `needsOcr: true` in `metadata.json` so those files can be batch-processed later with an OCR tool (e.g., `ocrmypdf` / Tesseract).

---

## 7. Data Schemas & Storage Design

### 7.1 Core Zod Schemas (`src/schemas.ts`)

All external API payloads, Crawlee `userData`, and persisted records are strictly validated with Zod v4:

- **`SearchQuerySchema`** — Structured query input supporting the research workflow in [`doc/target_sites_database.md`](doc/target_sites_database.md):
  - `discipline`: `'archaeology' | 'history' | 'philosophy' | 'humanities'`
  - `terms`: string[] (period/era anchors, primary corpus keywords, methodological lens)
  - `yearFrom?`, `yearTo?`, `openAccessOnly?`, `maxResults`
- **`PaperMetadataSchema`** — Canonical bibliographic record:
  - `id` (normalized DOI or deterministic URL hash)
  - `doi?`, `title`, `authors: { name, orcid?, affiliation? }[]`, `year?`, `publishedDate?`
  - `venue?` (journal/book title), `volume?`, `issue?`, `pages?`, `publisher?`
  - `abstract?`, `keywords: string[]`, `discipline?`
  - `canonicalUrl`, `sourceDatabase`, `oaPdfUrl?`, `citationCount?`, `referencedDois: string[]`
  - `scrapedAt` (ISO datetime)
- **`ArtifactRecordSchema`** — Downloaded content manifest:
  - `paperId`, `format: 'pdf' | 'html'`, `filePath`, `sha256`, `byteSize`
  - `pageCount?`, `needsOcr: boolean`, `extractedTextPath?`, `downloadedAt`, `authModeUsed`
- **`CrawlUserDataSchema`** — Typed Crawlee request metadata (`stage`, `adapterId`, `doi`, `canonicalUrl`, `retryAuthCount`).

### 7.2 Local Filesystem Layout

```text
human-hub-research-paper/
<<<<<<< HEAD
├── CONTEXT.md                 # This architecture & implementation plan
├── doc/                       # Learning notes & CUHK database reference docs
├── auth/                      # [GITIGNORED] Playwright storageState / browser profile (chmod 600)
├── storage/                   # [GITIGNORED] Crawlee RequestQueues, Datasets, KeyValueStores
├── data/                      # [GITIGNORED] Persistent research corpus
│   ├── catalog.jsonl          # Append-only / indexed master catalog of scraped papers
│   ├── exports/               # Generated BibTeX (.bib) and CSL-JSON (.json) for Zotero
│   └── papers/
│       └── 2025/
│           └── 10.1017_s0003598x24000123/
│               ├── metadata.json
│               ├── paper.pdf
│               ├── fulltext.html
│               └── fulltext.md
└── src/
    ├── main.ts                # CLI entrypoint & orchestration
    ├── config.ts              # Env/CLI config (auth mode, rate limits, caps, proxy URL)
    ├── schemas.ts             # Zod schemas & inferred TypeScript types
    ├── auth/
    │   ├── bootstrap.ts       # `pnpm run auth:login` headed 2FA login & storageState saver
    │   ├── session-guard.ts   # Login-redirect & paywall expiry detector
    │   └── proxy-url.ts       # CUHK Easy Access URL rewriter & canonicalizer
    ├── discovery/
    │   ├── openalex.ts        # OpenAlex API search & citation chaining client
    │   ├── crossref.ts        # Crossref DOI metadata resolver
    │   └── unpaywall.ts       # Legal OA PDF lookup client
    ├── adapters/
    │   ├── types.ts           # SiteAdapter interface
    │   ├── registry.ts        # Proxy-aware domain-to-adapter resolver
    │   ├── generic.ts         # Universal citation_* / DC.* / JSON-LD extractor
    │   ├── cuhk-libguides.ts  # Cheerio scraper for CUHK LibGuides
    │   ├── cambridge.ts       # Cambridge Core adapter
    │   ├── oxford.ts          # Oxford Academic adapter
    │   ├── muse.ts            # Project MUSE adapter
    │   ├── proquest.ts        #  proquest adapter
    │   ├── yale.ts            # Yale adapter (https://ehrafarchaeology-yale-edu.easyaccess1.lib.cuhk.edu.hk/)
    │   ├── jstor.ts           # JSTOR adapter (terms handling + scanned PDF
    flagging)
    │   └── sciencedirect.ts   # ScienceDirect adapter
    ├── crawler/
    │   ├── router.ts          # Crawlee PlaywrightRouter & Http/Cheerio handlers
    │   ├── rate-limiter.ts    # Per-domain cooldown & jitter controller
    │   └── pdf-downloader.ts  # 3-mode PDF fetcher + %PDF- magic-byte verifier
    ├── extractors/
    │   ├── html-article.ts    # Clean HTML full-text, footnotes & references → Markdown
    │   └── pdf-text.ts        # PDF text extraction & needsOcr heuristic
    └── storage/
        ├── repository.ts      # Atomic file writes, SHA-256 hashing, deduplication lookup
        └── exporters.ts       # BibTeX & CSL-JSON export for Zotero / Chicago style
=======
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
>>>>>>> 3ecc517 (feat: add open databases; openalex throttle 429 to crossref api)
```

---
eHRAF Archaeology
https://ehrafarchaeology-yale-edu.easyaccess1.lib.cuhk.edu.hk/

Philosophy Online 
https://www-pdcnet-org.easyaccess1.lib.cuhk.edu.hk/PDC_Viewentries-ng/index.jsp

<<<<<<< HEAD
Philosopher's Index 
https://www.proquest.com/philosophersindex/index?accountid=10371&parentSessionId=%2Bpl1be2LieL8%2F%2BE3J7DWAfsFLojk%2Bt4Oq2D8ZE9Xh4M%3D

https://libguides.lib.cuhk.edu.hk/west_his_civil

## 8. Phased Implementation & Learning Roadmap

Each phase produces a working, testable milestone while progressively teaching the scraping techniques outlined in [`doc/README.md`](doc/README.md):

### Phase 1 — Foundations, Schemas & Open API Discovery *(HTTP + JSON + Zod)*
- Update `.gitignore` to exclude `auth/`, `storage/`, and `data/`.
- Implement Zod schemas in [`src/schemas.ts`](src/schemas.ts) (`PaperMetadataSchema`, `ArtifactRecordSchema`, `SearchQuerySchema`).
- Build `src/discovery/openalex.ts` and `src/discovery/crossref.ts` to search Archaeology/History/Philosophy queries (e.g., `"Karahantepe" "Pre-Pottery Neolithic"`, `"Late Bronze Age Collapse" "Mediterranean"`) and resolve DOIs + citation chains.
- Download legal Open Access PDFs via direct HTTP (`fetch`) with `%PDF-` verification and save into `data/papers/`.
- **Learning outcome:** API-first scraping, typed validation with Zod, binary download verification, canonical DOI deduplication.

### Phase 2 — Static HTML Parsing & Generic Academic Extractor *(Cheerio)*
- Add `cheerio` (`pnpm add cheerio`).
- Build `src/adapters/cuhk-libguides.ts` to parse `https://libguides.lib.cuhk.edu.hk` and CUHK subject guides into a structured JSON catalog of subscribed databases.
- Build `src/adapters/generic.ts` to extract `citation_*`, `DC.*`, and JSON-LD `ScholarlyArticle` metadata from static HTML pages.
- **Learning outcome:** Fast DOM parsing without a browser, CSS selector engineering, fixture-based parser testing.

### Phase 3 — CUHK Institutional Auth & Session Lifecycle *(Playwright Auth)*
- Build `src/auth/bootstrap.ts` (`pnpm run auth:login`) for headed Chromium login with CUHK ID + 2FA and `storageState` persistence.
- Build `src/auth/proxy-url.ts` (CUHK Easy Access URL rewriter) and `src/auth/session-guard.ts` (SSO redirect & paywall detector).
- Add a `pnpm run auth:check` smoke command that verifies whether the saved session is still valid against a known CUHK-subscribed test URL.
- **Learning outcome:** Browser contexts, cookies/storageState persistence, handling SAML/EZproxy redirects cleanly without storing credentials.

### Phase 4 — Multi-Site Crawlee Pipeline & Publisher Adapters *(Crawlee + Playwright)*
- Implement `src/crawler/rate-limiter.ts`, `src/crawler/router.ts`, and `src/crawler/pdf-downloader.ts` using Crawlee `PlaywrightCrawler`.
- Wire `page.on('response')` network interception (for XHR-driven portals like LibrarySearch / Primo VE and signed PDF redirects) and `page.waitForEvent('download')` (for click-triggered downloads).
- Implement initial publisher adapters in priority order:
  1. `cambridge.ts` (Cambridge Core)
  2. `muse.ts` (Project MUSE)
  3. `oxford.ts` (Oxford Academic)
  4. `brill.ts` / `degruyter.ts`
  5. `jstor.ts` & `sciencedirect.ts`
- Implement resumable crawl state (`purgeOnStart: false` on `--resume`) so auth expiration never loses queue progress.
- **Learning outcome:** Production crawl orchestration, network interception, download automation, per-domain politeness, graceful failure recovery.

### Phase 5 — Content Extraction, Catalog & Zotero Integration *(Data Pipeline)*
- Add `unpdf` (or `pdfjs-dist`) for `src/extractors/pdf-text.ts` + `needsOcr` flagging.
- Implement `src/extractors/html-article.ts` to convert HTML full-text + footnotes + bibliography into clean Markdown.
- Build `src/storage/exporters.ts` to export collected metadata to **BibTeX (`.bib`)** and **CSL-JSON** for direct import into Zotero (supporting Chicago Author-Date / Notes-Bibliography workflows).
=======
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
>>>>>>> 3ecc517 (feat: add open databases; openalex throttle 429 to crossref api)

---

## 9. Verification & Testing Strategy

1. **Offline Fixture Unit Tests:** Save anonymized HTML snapshots from each target publisher (`tests/fixtures/*.html`) and test `generic.ts` and publisher adapters offline—ensuring selector updates never require hitting live university databases repeatedly.
2. **Core Utility Tests:** Verify DOI normalization, CUHK Easy Access URL encoding/decoding, `%PDF-` magic-byte rejection of HTML paywall pages, and per-domain rate limiter timing.
3. **Dry-Run Mode (`--dry-run`):** Resolves queries, prints matched adapters, rewritten URLs, and deduplication hits without making publisher requests or downloading files.
4. **Capped Live Smoke Tests:**
   - Phase 1–2: Run against OpenAlex API + public CUHK LibGuides (`--limit 5`).
   - Phase 3–4: Run `auth:check`, then scrape `--limit 2` known DOIs per adapter while inspecting Crawlee logs and verifying downloaded PDFs open cleanly.

---

## 10. Open Decisions Before Phase 1 Coding

- **CUHK Easy Access Exact Prefix:** Confirm the exact CUHK Easy Access proxy prefix from the CUHK Library Off-Campus Access bookmarklet (configured in `.env` as `CUHK_PROXY_PREFIX`, never hardcoded).
- **Primary Target Publishers for First Live Test:** Pick 1–2 priority databases from [`doc/target_sites_database.md`](doc/target_sites_database.md) (recommended: **OpenAlex + Cambridge Core** first, since Cambridge Core has clean HTML structure and reliable `citation_pdf_url` metadata).
- **Catalog Backend:** Start with JSONL (`data/catalog.jsonl`) in Phases 1–4 for simplicity, upgrading to `better-sqlite3` in Phase 5 if the corpus grows past a few hundred papers.


//

Implemented the academic research paper crawler and scraper tool planned in [CONTEXT.md](file:///Users//workspace/human-hub-research-paper/CONTEXT.md), including `cheerio` and `unpdf` dependencies, full TypeScript strict-mode compilation, and automated unit tests.

### What Was Built

- **Core Config & Schemas**
  - [src/schemas.ts](file:///Users//workspace/human-hub-research-paper/src/schemas.ts) — Zod v4 schemas (`SearchQuerySchema`, `PaperMetadataSchema`, `ArtifactRecordSchema`, `StructuredArticleBodySchema`, `CrawlUserDataSchema`, `LibGuideDatabaseSchema`) plus `normalizeDoi`, `buildPaperId`, and `sanitizeSlug`.
  - [src/config.ts](file:///Users//workspace/human-hub-research-paper/src/config.ts) & [.env.example](file:///Users//workspace/human-hub-research-paper/.env.example) — Zero-dependency `.env` loading, CUHK proxy settings, ProQuest `accountid=10371`, and rate-limit/concurrency guardrails.
  - [.gitignore](file:///Users//workspace/human-hub-research-paper/.gitignore) — Root-anchored ignores for `/auth/`, `/storage/`, and `/data/`.

- **CUHK Institutional Auth & Session Lifecycle (`src/auth/`)**
  - [src/auth/proxy-url.ts](file:///Users//workspace/human-hub-research-paper/src/auth/proxy-url.ts) — CUHK Easy Access URL rewriting (`toCuhkEasyAccessUrl`), reverse proxy unwrapping (`fromCuhkEasyAccessUrl`, including hyphenated EZproxy hosts such as `ehrafarchaeology-yale-edu.easyaccess1.lib.cuhk.edu.hk` and `www-pdcnet-org.easyaccess1.lib.cuhk.edu.hk`), and ProQuest `accountid` handling.
  - [src/auth/session-guard.ts](file:///Users//workspace/human-hub-research-paper/src/auth/session-guard.ts) — Detects CUHK SSO / EZproxy login redirects, HTTP `401`/`403`/`429`, Cloudflare/CAPTCHA challenges, and paywall fallbacks.
  - [src/auth/bootstrap.ts](file:///Users//workspace/human-hub-research-paper/src/auth/bootstrap.ts) — Headed Playwright interactive CUHK login + 2FA bootstrap (`runAuthLogin`) saving `auth/cuhk-state.json` (`chmod 0600`), session health verification (`runAuthCheck`), and context cookie injection.

- **Discovery Clients (`src/discovery/`)**
  - [src/discovery/openalex.ts](file:///Users//workspace/human-hub-research-paper/src/discovery/openalex.ts) — OpenAlex Works search, inverted-index abstract reconstruction, and forward citation chaining (`fetchOpenAlexCitedBy`).
  - [src/discovery/crossref.ts](file:///Users//workspace/human-hub-research-paper/src/discovery/crossref.ts) & [src/discovery/unpaywall.ts](file:///Users//workspace/human-hub-research-paper/src/discovery/unpaywall.ts) — Canonical DOI metadata resolution and legal OA PDF lookup.

- **Multi-Site Adapters (`src/adapters/`)**
  - [src/adapters/registry.ts](file:///Users//workspace/human-hub-research-paper/src/adapters/registry.ts) & [src/adapters/generic.ts](file:///Users//workspace/human-hub-research-paper/src/adapters/generic.ts) — Proxy-aware `AdapterRegistry` with universal Highwire Press (`citation_*`), Dublin Core (`DC.*`), and JSON-LD `ScholarlyArticle` fallback.
  - [src/adapters/cuhk-libguides.ts](file:///Users//workspace/human-hub-research-paper/src/adapters/cuhk-libguides.ts) — Static Cheerio scraper for CUHK LibGuides (`az.php?s=48240`, `west_his_civil`, `archaeology_cultural_heritage`, `chinese_history`).
  - Publisher adapters: [cambridge.ts](file:///Users//workspace/human-hub-research-paper/src/adapters/cambridge.ts), [oxford.ts](file:///Users//workspace/human-hub-research-paper/src/adapters/oxford.ts), [muse.ts](file:///Users//workspace/human-hub-research-paper/src/adapters/muse.ts), [jstor.ts](file:///Users//workspace/human-hub-research-paper/src/adapters/jstor.ts), [brill-degruyter.ts](file:///Users//workspace/human-hub-research-paper/src/adapters/brill-degruyter.ts), [sciencedirect.ts](file:///Users//workspace/human-hub-research-paper/src/adapters/sciencedirect.ts), [proquest.ts](file:///Users//workspace/human-hub-research-paper/src/adapters/proquest.ts), [yale.ts](file:///Users//workspace/human-hub-research-paper/src/adapters/yale.ts) (eHRAF Archaeology), and [pdcnet.ts](file:///Users//workspace/human-hub-research-paper/src/adapters/pdcnet.ts) (Philosophy Online).

- **Crawler, Extractors, Storage & CLI**
  - [src/crawler/rate-limiter.ts](file:///Users//workspace/human-hub-research-paper/src/crawler/rate-limiter.ts) — Per-domain politeness cooldown with jitter, `Retry-After` backoff, and circuit breaker.
  - [src/crawler/pdf-downloader.ts](file:///Users//workspace/human-hub-research-paper/src/crawler/pdf-downloader.ts) — Direct HTTP OA downloader + 3-strategy Playwright PDF downloader (`context.request`, `waitForEvent('download')`, `page.on('response')`) with `%PDF-` magic-byte verification.
  - [src/crawler/router.ts](file:///Users//workspace/human-hub-research-paper/src/crawler/router.ts) & [src/crawler/orchestrator.ts](file:///Users//workspace/human-hub-research-paper/src/crawler/orchestrator.ts) — Tier 1 → Tier 3 Crawlee v4 `PlaywrightCrawler` pipeline with graceful `crawler.stop()` on auth expiry and `--resume` support.
  - [src/extractors/html-article.ts](file:///Users//workspace/human-hub-research-paper/src/extractors/html-article.ts) & [src/extractors/pdf-text.ts](file:///Users//workspace/human-hub-research-paper/src/extractors/pdf-text.ts) — HTML article/footnote/reference Markdown extraction and `unpdf` text extraction with scanned-PDF (`needsOcr`) detection.
  - [src/storage/repository.ts](file:///Users//workspace/human-hub-research-paper/src/storage/repository.ts) & [src/storage/exporters.ts](file:///Users//workspace/human-hub-research-paper/src/storage/exporters.ts) — Atomic file persistence, SHA-256 checksums, `data/catalog.jsonl` deduplication, and BibTeX + CSL-JSON Zotero export.
  - [src/main.ts](file:///Users//workspace/human-hub-research-paper/src/main.ts) — CLI entrypoint with `discover`, `crawl`, `libguides`, `auth login/check`, `extract`, `export`, and `adapters`.

### Verification Results
- `pnpm run build` (`tsc --noEmit && tsc`) — Passed with 0 errors.
- `pnpm test` ([tests/schemas.test.ts](file:///Users//workspace/human-hub-research-paper/tests/schemas.test.ts), [tests/proxy-url.test.ts](file:///Users//workspace/human-hub-research-paper/tests/proxy-url.test.ts), [tests/adapters.test.ts](file:///Users//workspace/human-hub-research-paper/tests/adapters.test.ts), [tests/extractors-storage.test.ts](file:///Users//workspace/human-hub-research-paper/tests/extractors-storage.test.ts)) — **16/16 tests passed**.
- CLI smoke tests verified `pnpm start adapters`, `pnpm start crawl --dry-run --auth-mode ezproxy ...`, and live OpenAlex search (`pnpm start discover --query "Karahantepe Pre-Pottery Neolithic" --discipline archaeology --limit 3 --dry-run`).

### Quick Start Commands
```bash
# 1. Copy env template and adjust CONTACT_EMAIL / AUTH_MODE if needed
cp .env.example .env

# 2. Discover papers via OpenAlex & download legal OA PDFs (no login required)
pnpm start discover --query "Late Bronze Age Collapse Mediterranean" --discipline history --limit 5 --enrich-unpaywall --download-oa

# 3. Bootstrap CUHK institutional session (opens Chromium for CUHK Login + 2FA)
pnpm run auth:login -- --publishers yale,pdcnet,proquest,sciencedirect
pnpm run auth:check

# 4. Dry-run & crawl across CUHK-authenticated publishers
pnpm start crawl --from-catalog --auth-mode ezproxy --limit 5 --dry-run
pnpm start crawl --from-catalog --auth-mode ezproxy --limit 5

# 5. Export BibTeX & CSL-JSON for Zotero
pnpm start export
```
