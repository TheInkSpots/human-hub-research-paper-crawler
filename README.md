# human-hub-research-paper

A modular TypeScript CLI tool for **discovering, crawling, paced-downloading, searching, and extracting academic research papers (PDF & HTML full-text)** across multiple humanities, archaeology, history, and philosophy databases—with built-in **CUHK Easy Access (EZproxy) + 2FA** institutional session support and Zotero-ready exports.

Built with **Node.js (ESM)**, **TypeScript**, **Crawlee v4**, **Playwright**, **Cheerio**, **Zod v4**, and **unpdf**.

> For full architectural rationale, see [`CONTEXT.md`](CONTEXT.md).

---

## Quick Start (3 Steps)

```bash
# 1. Install dependencies & Chromium
pnpm install && pnpm exec playwright install chromium && cp .env.example .env

# 2. Log into CUHK Easy Access + 2FA once (saves cookies locally to auth/cuhk-state.json)
pnpm run auth:login --publishers yale,pdcnet,proquest,sciencedirect
pnpm run auth:check

# 3. Discover & download papers at a safe anti-bot pace (e.g. 1 paper every 5 minutes), then search locally
pnpm start download --publishers cambridge,springer --discipline history --keywords "Late Bronze Age,Mediterranean" --interval 5 --limit 3 --auth-mode ezproxy --dry-run
pnpm start search --query "aristotle phronesis" --subject philosophy
```

---

## Features

- **API-First Discovery (`discover`):** Search papers by keyword, discipline, publisher, and year via **OpenAlex** (`concepts.id` + `publisher_lineage`), resolve canonical DOIs via **Crossref**, and find legal free PDFs via **Unpaywall** before touching paywalled sites.
- **Paced Anti-Bot Downloads (`download`):** Filter by **specific publishers**, **disciplines**, and **keywords**, then download one paper every **1, 5, or 10 minutes** (with ±15% human-like random jitter) while printing live ETAs, per-paper fetch times, total wait time, and graceful `Ctrl+C` summaries.
- **Safe University Login (`auth:login` / `auth:check`):** Interactive headed Chromium login saves your post-2FA CUHK cookies locally (`auth/cuhk-state.json`, `chmod 600`)—no passwords are ever stored in code or `.env`.
- **Multi-Site Publisher Adapters (`crawl`):** Proxy-aware adapter registry supporting **Cambridge Core**, **Oxford Academic**, **Project MUSE**, **JSTOR**, **Brill & De Gruyter**, **ScienceDirect**, **ProQuest (Philosopher's Index)**, **Yale eHRAF Archaeology & World Cultures**, **Philosophy Online (PDC)**, plus a universal academic fallback (`citation_*`, `DC.*`, JSON-LD) for **Gale ECCO/NCCO**, **EBSCO Historical Abstracts**, **Electronic Enlightenment**, **Empire Online**, and other databases.
- **Reliable 3-Strategy PDF Acquisition + Integrity Verification:** Combines Playwright `APIRequestContext`, click-triggered browser downloads, and network response interception (`application/pdf` & `application/octet-stream`)—verifying `%PDF-` magic bytes so HTML login/paywall pages are never saved as corrupt `.pdf` files.
- **Local Full-Text & Subject Search (`search`):** Search downloaded papers offline across metadata **and** extracted PDF/HTML full text (`fulltext.txt`, `fulltext.md`) with accent-insensitive matching (`phronesis` matches `Phronēsis`), quoted phrases, weighted relevance ranking, and context snippets.
- **Content Extraction & Zotero Export (`extract` / `export`):** Converts HTML articles (sections, footnotes, references) into Markdown, extracts PDF text with automatic scanned-PDF (`needsOcr`) detection, and exports **BibTeX (`.bib`)** and **CSL-JSON (`.csl.json`)**.
- **Built-In Politeness & Safety Guardrails:** Per-domain cooldown delays with jitter (`10–15s`), hard `--limit` caps, `403`/`429`/Cloudflare circuit breakers, and graceful pause/resume (`--resume`) when institutional sessions expire.

---

## How It Works

```text
  [1. Discover]  OpenAlex API (keywords + discipline concepts + publisher_lineage)
        │        + Unpaywall API (finds legal free OA PDFs first)
        ▼
  [2. Auth]      auth/cuhk-state.json (cookies saved from your headed Chromium CUHK 2FA login)
        │        Rewrites paywalled URLs -> https://easyaccess1.lib.cuhk.edu.hk/login?qurl=<encoded>
        ▼
  [3. Route]     AdapterRegistry unwraps hyphenated EZproxy hosts -> picks publisher adapter
        │        (cambridge | oxford | muse | jstor | brill-degruyter | sciencedirect | proquest | yale | pdcnet | generic)
        ▼
  [4. Acquire]   Tier 1: Direct OA HTTP fetch (fast, no browser)
        │        Tier 3: Crawlee PlaywrightCrawler + 3-strategy PDF download + %PDF- magic check
        ▼
  [5. Store]     data/catalog.jsonl + data/papers/<year>/<slug>/{metadata.json, paper.pdf, fulltext.txt, fulltext.md}
        │
        ▼
  [6. Use]       pnpm start search (offline keyword/subject/full-text search)  &  pnpm start export (Zotero BibTeX / CSL-JSON)
```

---

## Responsible Use Notice

University library licenses prohibit bulk/systematic harvesting of entire journals or databases. Always:
- Keep `--limit` small (`3–10`) for targeted personal research and literature reviews.
- Use `--interval 5` or `--interval 10` with `pnpm start download` for stricter paywalled publishers.
- Use `--dry-run` before running a new crawl or paced download to verify target URLs, adapters, proxy routing, and estimated time.
- Never commit `.env`, `auth/`, `storage/`, or `data/` (already gitignored).

---

## 1. Installation & Setup

### Prerequisites
- **Node.js** `>= 22`
- **pnpm** (`corepack enable` or `pnpm@12`)

### Install Dependencies & Chromium
```bash
pnpm install
npx playwright install chromium
```

### Configure Environment
```bash
cp .env.example .env
```

Review `.env`:
```dotenv
# open-access-only | ezproxy | shibboleth | campus-vpn
AUTH_MODE=open-access-only

# Official CUHK Easy Access HTTPS gateway (?qurl= takes URL-encoded targets)
CUHK_PROXY_PREFIX=https://easyaccess1.lib.cuhk.edu.hk/login?qurl=

# CUHK institutional account ID for ProQuest (e.g., Philosopher's Index)
PROQUEST_ACCOUNT_ID=10371

# Saved Playwright session cookies (created by `pnpm run auth:login`)
AUTH_STATE_PATH=./auth/cuhk-state.json

# Polite contact email for OpenAlex / Crossref / Unpaywall APIs
CONTACT_EMAIL=your-email@link.cuhk.edu.hk

# Safety defaults
DEFAULT_LIMIT=10
MAX_CONCURRENCY=1
MIN_DOMAIN_DELAY_MS=10000
HEADLESS=true
```

---

## 2. Authenticate with CUHK Login & 2FA

Before crawling paywalled university databases, bootstrap your CUHK session once:

```bash
# Opens a visible Chromium window at CUHK Easy Access + extra publisher tabs
pnpm run auth:login --publishers yale,pdcnet,proquest,sciencedirect
```

1. Log in with your **CUHK ID + password** and approve **2FA** on your phone.
2. If you plan to use **ScienceDirect** (direct institutional login), **ProQuest**, or Cloudflare-protected sites (**Philosophy Online / `pdcnet`**), visit those opened tabs as well so their cookies are saved.
3. Return to the terminal and press **ENTER**. Your cookies are saved to `auth/cuhk-state.json` (`0600`).

### Verify Your Saved Session
```bash
pnpm run auth:check
```

A healthy session reports `ok: true` and `proxied: true`:
```text
CUHK Auth Check: {
  ok: true,
  finalUrl: 'https://www-cambridge-org.easyaccess1.lib.cuhk.edu.hk/core',
  status: 'ok',
  proxied: true,
  reason: undefined
}
```

> If your session expires mid-crawl, the tool stops cleanly without losing queue progress. Re-run `pnpm run auth:login`, then resume with `pnpm start crawl ... --resume` (or re-run `pnpm start download ...`, which skips already-downloaded PDFs automatically).

---

## 3. Paced Anti-Bot Downloads & Discovery

### A. Paced Download by Publisher, Discipline & Keywords (`1` / `5` / `10` min per paper)
Use `pnpm start download` to discover papers from **specific publishers**, **disciplines**, and **keywords**, then download them one-by-one at **1, 5, or 10 minutes per paper** (±15% human-like jitter) to avoid bot detection—with upfront ETA, live progress, and a full process timing report:

```bash
# List all built-in publisher presets
pnpm start download --list-publishers

# Preview matched papers & estimated total process time first (--dry-run)
pnpm start download \
  --publishers cambridge,springer \
  --discipline history \
  --keywords "Late Bronze Age,Mediterranean" \
  --interval 5 \
  --limit 3 \
  --auth-mode ezproxy \
  --dry-run

# Download 1 paper every 1 minute (fast polite pace)
pnpm start download \
  --publishers springer,oxford \
  --discipline philosophy \
  --query "Aristotle practical wisdom phronesis" \
  --interval 1 \
  --limit 5 \
  --auth-mode ezproxy

# Download 1 paper every 5 minutes (recommended for Cambridge / Brill / MUSE)
pnpm start download \
  --publishers cambridge,brill \
  --discipline history,archaeology \
  --keywords "Late Bronze Age,Aegean" \
  --interval 5 \
  --limit 5 \
  --auth-mode ezproxy

# Download 1 paper every 10 minutes (ultra-conservative anti-bot pace)
pnpm start download \
  --publishers oxford,uchicago \
  --discipline history \
  --keywords "Roman Empire,trade" \
  --interval 10 \
  --limit 4 \
  --auth-mode ezproxy
```

#### Built-In Publisher Presets (`--publishers` / `-p`)
| Preset Alias | Publisher |
| --- | --- |
| `cambridge` | Cambridge University Press |
| `oxford` | Oxford University Press |
| `springer` | Springer / Springer Nature |
| `elsevier`, `sciencedirect` | Elsevier (ScienceDirect) |
| `brill` | Brill |
| `degruyter` | De Gruyter |
| `brill-degruyter` | Brill & De Gruyter |
| `muse`, `jhup` | Project MUSE / Johns Hopkins University Press |
| `pdcnet`, `pdc` | Philosophy Documentation Center (Philosophy Online) |
| `tandf`, `taylor`, `routledge` | Taylor & Francis / Routledge |
| `wiley` | Wiley |
| `sage` | SAGE Publishing |
| `uchicago`, `chicago` | University of Chicago Press |

> You can also pass any custom publisher name (e.g., `--publishers "MIT Press"`), which is resolved dynamically via the OpenAlex `/publishers` API.

#### Sample Paced Timing Report
```text
=== Paced Download Timing & Summary ===
Started             : 2026-12-10T17:10:00.000Z
Finished            : 2026-12-10T17:20:24.000Z
Total process time  : 10m 24s
Active download time: 24.0s
Total anti-bot wait : 10m 00s
Avg fetch / paper   : 8.0s
Interval setting    : 5 min/paper (±15% jitter)
Results             : discovered=9 | skipped_existing=1 | processed=3 | pdfs=3 | html=2 | paywalled=0 | errors=0
```

> Already-downloaded PDFs are skipped before queuing (no wasted waits), expired CUHK sessions stop immediately, and pressing `Ctrl+C` interrupts any active wait cleanly and prints the partial timing summary.

### B. Discover Only (OpenAlex + Unpaywall)
Search OpenAlex, save normalized metadata to `data/catalog.jsonl`, and optionally download legal Open Access PDFs immediately:

```bash
# History example
pnpm start discover   --query "Late Bronze Age Collapse Mediterranean"   --discipline history   --year-from 2015   --limit 5   --enrich-unpaywall  --download-oa

# Archaeology example filtered by specific publishers
pnpm start discover \
  --query '"Karahantepe" "Pre-Pottery Neolithic"' \
  --discipline archaeology \
  --publishers cambridge,oxford \
  --limit 5 \
  --enrich-unpaywall \
  --download-oa

# Philosophy example
pnpm start discover   --query "Aristotle practical wisdom phronesis"   --discipline philosophy   --limit 5   --enrich-unpaywall

# Forward citation chaining ("Cited by" on an OpenAlex Work ID)
pnpm start discover --cited-by W2741809807 --limit 10
```

Add `--dry-run` to preview results without saving or downloading.

---

## 4. Scrape CUHK LibGuides Database Lists

Extract a structured JSON catalog (`data/cuhk-libguides-databases.json`) of all subscribed databases—including their unwrapped canonical URLs—from CUHK subject guides:

```bash
# Default humanities guides (A-Z list, Archaeology, Western History, Chinese History)
pnpm start libguides

# Or target a specific CUHK LibGuide page (e.g., Western History & Civilization)
pnpm start libguides --urls "https://libguides.lib.cuhk.edu.hk/west_his_civil"
```

This parses databases such as **Brill's Medieval Reference Library**, **eHRAF Archaeology**, **eHRAF World Cultures**, **Eighteenth Century Collections Online (ECCO)**, **Nineteenth Century Collections Online (NCCO)**, **Electronic Enlightenment**, **Empire Online**, and **Historical Abstracts**.

---

## 5. Publisher Examples: Getting PDFs & Full-Text HTML

Always preview routing first with `--dry-run`, or pass `--headed` when testing a new database so you can watch Chromium navigate in real time.

> **Tip:** You can pass **either** a canonical publisher URL (`https://www.cambridge.org/...`) **or** an already-proxied CUHK Easy Access URL (`https://ehrafarchaeology-yale-edu.easyaccess1.lib.cuhk.edu.hk/...`). The tool automatically unwraps proxy hostnames to select the right adapter and deduplicate cleanly.

### A. eHRAF Archaeology & eHRAF World Cultures (Yale)
Dedicated adapter: `yale` (`ehrafarchaeology.yale.edu`, `ehrafworldcultures.yale.edu`).

```bash
# Dry-run check (accepts either proxied CUHK URL or canonical Yale URL)
pnpm start crawl \
  --auth-mode ezproxy \
  --dry-run \
  --urls "https://ehrafarchaeology-yale-edu.easyaccess1.lib.cuhk.edu.hk/"

# Crawl a specific eHRAF Archaeology document / tradition page (HTML + PDF if available)
pnpm start crawl \
  --auth-mode ezproxy \
  --headed \
  --limit 3 \
  --urls "https://ehrafarchaeology-yale-edu.easyaccess1.lib.cuhk.edu.hk/<document-or-tradition-path>"

# eHRAF World Cultures works identically
pnpm start crawl \
  --auth-mode ezproxy \
  --limit 3 \
  --urls "http://ehrafworldcultures.yale.edu/<document-path>"
```

### B. Philosophy Online (Philosophy Documentation Center / `pdcnet.org`)
Dedicated adapter: `pdcnet` (`pdcnet.org`).

```bash
# Crawl an article page from Philosophy Online via CUHK Easy Access
# (Pass --headed if Cloudflare bot check requires interactive approval)
pnpm start crawl \
  --auth-mode ezproxy \
  --headed \
  --limit 3 \
  --urls "https://www-pdcnet-org.easyaccess1.lib.cuhk.edu.hk/collection/fshow?id=<article-id>"
```

### C. Philosopher's Index (ProQuest)
Dedicated adapter: `proquest` (`proquest.com`). Automatically preserves CUHK's `accountid=10371` parameter and strips temporary session tokens (`parentSessionId`) for clean deduplication.

```bash
# Crawl a ProQuest / Philosopher's Index document view URL
pnpm start crawl \
  --auth-mode ezproxy \
  --limit 3 \
  --urls "https://www.proquest.com/philosophersindex/docview/<doc-id>?accountid=10371"
```

### D. Brill's Medieval Reference Library, Brill & De Gruyter
Dedicated adapter: `brill-degruyter` (`brill.com`, `degruyter.com`, `degruyterbrill.com`).

```bash
# Crawl an entry or journal article from Brill / Brill's Medieval Reference Library
pnpm start crawl \
  --auth-mode ezproxy \
  --limit 3 \
  --urls "https://referenceworks.brill.com/display/entries/<entry-id>"

# Or by DOI (resolved automatically via Crossref + Unpaywall first)
pnpm start crawl \
  --auth-mode ezproxy \
  --dois "10.1163/<brill-doi>,10.1515/<degruyter-doi>"
```

### E. Cambridge Core, Oxford Academic, Project MUSE & JSTOR
Dedicated adapters: `cambridge`, `oxford`, `muse`, `jstor`.

```bash
# Crawl by DOI across multiple publishers in one command
pnpm start crawl \
  --auth-mode ezproxy \
  --limit 5 \
  --dois "10.1017/S0003598X24000123,10.1093/pastj/gtab001"

# Or pass publisher article URLs directly
pnpm start crawl \
  --auth-mode ezproxy \
  --limit 4 \
  --urls "https://www.cambridge.org/core/journals/antiquity/article/<slug>,https://academic.oup.com/past/article/<slug>,https://muse.jhu.edu/article/<id>,https://www.jstor.org/stable/<id>"
```

> **Note on JSTOR:** The `jstor` adapter enforces a conservative `15s` per-request delay, automatically clicks `"Accept and proceed"` on JSTOR's terms modal, and flags scanned backfile PDFs with `needsOcr: true`.

### F. Historical Primary-Source Databases (CUHK Western History Guide)
Databases from [`https://libguides.lib.cuhk.edu.hk/west_his_civil`](https://libguides.lib.cuhk.edu.hk/west_his_civil) are handled automatically through CUHK Easy Access by the universal `generic` adapter (Highwire `citation_*`, Dublin Core, JSON-LD, and `.pdf` link detection):

| Database | Canonical / Entry URL | Notes |
| --- | --- | --- |
| **Eighteenth Century Collections Online (ECCO)** | `https://infotrac.gale.com/itweb/cuhk?db=ECCO` | Gale primary-source monograph scans (`1701–1800`); often flagged `needsOcr: true` |
| **Nineteenth Century Collections Online (NCCO)** | `https://infotrac.gale.com/itweb/cuhk?db=NCCO` | Gale archival scans (`1479–2003`) |
| **Electronic Enlightenment** | `http://www.e-enlightenment.com/` | Historical letters (`1600–1909`); rich HTML full-text extracted to `fulltext.md` |
| **Empire Online** | `https://www.empire.amdigital.co.uk` | Adam Matthew archival documents; test with `--headed` if PDF viewer uses JS buttons |
| **Historical Abstracts (EBSCOhost)** | `http://search.ebscohost.com/login.asp?profile=ehost&defaultdb=hia` | Journal index + full-text PDFs on EBSCOhost |

Example crawling specific document pages from these databases:
```bash
pnpm start crawl \
  --auth-mode ezproxy \
  --headed \
  --limit 3 \
  --urls "https://www.e-enlightenment.com/item/<letter-id>,https://galeapps.gale.com/apps/ECCO/<doc-id>"
```

### G. ScienceDirect (Elsevier — Direct Institutional Shibboleth Login)
ScienceDirect supports direct CUHK institutional sign-in without EZproxy:

```bash
# 1. Sign into ScienceDirect via CUHK in the auth browser window
pnpm run auth:login --publishers sciencedirect

# 2. Crawl ScienceDirect articles using shibboleth mode
pnpm start crawl \
  --auth-mode shibboleth \
  --limit 3 \
  --urls "https://www.sciencedirect.com/science/article/pii/<PII>"
```

### H. Batch-Crawl Papers Already Discovered in Your Catalog
After running `pnpm start discover ...`, pull full-text HTML & PDFs for all un-downloaded catalog entries:

```bash
# 1. Preview what will be fetched and how each URL will be routed
pnpm start crawl --from-catalog --auth-mode ezproxy --limit 5 --dry-run

# 2. Run the crawl
pnpm start crawl --from-catalog --auth-mode ezproxy --limit 5
```

---

## 6. Searching Downloaded Papers, Extracting Text & Zotero Export

### Search Downloaded Papers by Keywords & Subjects
`pnpm start search` searches your local downloaded library offline across metadata (`title`, `keywords`, `abstract`, `authors`, `venue`, `discipline`) **and** extracted full-text files (`fulltext.txt` from PDFs and `fulltext.md` from HTML):

- **Accent-insensitive matching:** Uses Unicode `NFD` folding so `phronesis` matches `Phronēsis` and `gobekli` matches `Göbekli`.
- **Quoted phrases & AND/OR logic:** Supports exact phrases (`'"practical wisdom"'`), requires ALL terms by default, or use `--any` for OR matching.
- **Weighted relevance ranking + context snippets:** Ranks `discipline > title > keywords > abstract > venue/author > full text` and prints matching excerpts with local file paths.

```bash
# List all disciplines and top subject keywords in your downloaded library
pnpm start search --list-subjects

# Search downloaded papers by keywords + subject/discipline
pnpm start search --query "aristotle phronesis" --subject philosophy

# Search using comma-separated keywords + subject
pnpm start search --keywords "mediterranean,climate" --subject history

# Exact quoted phrase + free-text subject topic + year range + PDF only
pnpm start search --query '"practical wisdom"' --subject "business ethics" --year-from 2015 --format pdf

# Shorthand positional query words
pnpm start search aristotle polis --subject philosophy

# OR matching (--any), include non-downloaded catalog records (--all), or JSON output (--json)
pnpm start search --query "drought polis" --any --all --json
```

### Output Directory Layout
Every scraped paper is stored atomically under `data/papers/<year>/<sanitized-id>/`:

```text
data/
├── catalog.jsonl                    # Master deduplicated catalog (one JSON document per line)
├── cuhk-libguides-databases.json    # Output of `pnpm start libguides`
├── exports/
│   ├── library.bib                  # BibTeX export for Zotero / LaTeX / EndNote
│   └── library.csl.json             # Native CSL-JSON export for Zotero (Chicago styles)
└── papers/
    └── 2023/
        └── 10.15184_aqy.2023.187/
            ├── metadata.json        # Validated metadata + artifact hashes + OCR status
            ├── paper.pdf            # Verified PDF (%PDF- magic header checked)
            ├── fulltext.txt         # Text extracted locally via unpdf
            ├── fulltext.html        # Raw HTML snapshot (when HTML full-text is available)
            └── fulltext.md          # Clean Markdown with sections, footnotes & references
```

### Re-Run Local PDF Text & Scanned-PDF (`needsOcr`) Detection
Older historical backfiles (JSTOR, ECCO, NCCO, Empire Online) are frequently image-only scans. PDFs with `< 200` non-whitespace characters per page are automatically marked `"needsOcr": true`:

```bash
pnpm start extract
```

### Export to Zotero (BibTeX & CSL-JSON)
```bash
pnpm start export
```
Then in **Zotero**: `File → Import…` → select `data/exports/library.csl.json` (recommended for clean Chicago Author-Date / Notes-Bibliography metadata) or `data/exports/library.bib`.

---

## 7. CLI Command Reference

| Command | Purpose | Key Options |
| --- | --- | --- |
| `pnpm start download` | Paced anti-bot download by publisher, discipline & keywords with timing report | `--publishers`/`-p`, `--discipline`/`-d`, `--query`/`-q`, `--keywords`/`-k`, `--interval`/`-i` (`1`, `5`, `10`), `--no-jitter`, `--auth-mode`, `--year-from`, `--year-to`, `--oa-only`, `--limit`, `--headed`, `--dry-run`, `--list-publishers` |
| `pnpm start discover` | Search OpenAlex + Unpaywall & download OA PDFs | `--query`, `--discipline`, `--publishers`, `--year-from`, `--year-to`, `--oa-only`, `--enrich-unpaywall`, `--download-oa`, `--cited-by`, `--limit`, `--dry-run` |
| `pnpm start crawl` | Acquire metadata, HTML & PDFs across publishers | `--urls`, `--dois`, `--from-catalog`, `--auth-mode`, `--limit`, `--resume`, `--headed`, `--dry-run` |
| `pnpm start search` | Search locally downloaded papers & full text | `--query`/`-q`, `--keywords`/`-k`, `--subject`/`-s`, `--discipline`/`-d`, `--author`, `--year-from`, `--year-to`, `--format`, `--all`, `--metadata-only`, `--any`, `--list-subjects`, `--limit`, `--json` |
| `pnpm start libguides` | Scrape CUHK LibGuides database directories | `--urls` |
| `pnpm run auth:login` | Open Chromium for interactive CUHK Login + 2FA | `--publishers <comma-list>` |
| `pnpm run auth:check` | Verify saved CUHK Easy Access session health | `--url <testUrl>` |
| `pnpm start extract` | Extract text & flag scanned PDFs (`needsOcr`) | — |
| `pnpm start export` | Export BibTeX & CSL-JSON for Zotero | — |
| `pnpm start adapters` | List all registered adapters & rate limits | — |
| `pnpm run build` | Type-check and compile TypeScript to `dist/` | — |
| `pnpm test` | Run offline unit & fixture test suite | — |

---

## 8. Project Structure & Extending with New Adapters

```text
src/
├── main.ts                     # CLI entrypoint (download, discover, crawl, search, libguides, auth, extract, export, adapters)
├── config.ts                   # Environment (.env) loader
├── schemas.ts                  # Zod v4 schemas + DOI / paperId normalization
├── auth/                       # CUHK Easy Access URL rewriter, cookie bootstrap, session/CAPTCHA guards
├── discovery/                  # OpenAlex (publisher + discipline filters), Crossref, Unpaywall clients
├── adapters/                   # SiteAdapter registry + Cambridge, Oxford, MUSE, JSTOR, Brill/De Gruyter, ScienceDirect, ProQuest, Yale eHRAF, PDCNet, LibGuides, Generic fallback
├── crawler/                    # Crawlee orchestrator, router, paced-downloader, rate-limiter, 3-strategy PDF downloader, page-utils
├── extractors/                 # HTML-to-Markdown article extractor & local PDF text/OCR detector (unpdf)
└── storage/                    # Atomic repository, local full-text search engine, BibTeX & CSL-JSON exporters
tests/                          # Offline unit & HTML fixture tests (`pnpm test`)
```

### Adding a New Publisher Adapter
To add specialized selectors for another database (e.g., Gale ECCO/NCCO or EBSCOhost):

1. Create a new adapter file in `src/adapters/` implementing [`SiteAdapter`](src/adapters/types.ts):
   - Set `id`, `domains`, `authStrategy`, and `minDelayMs`.
   - Call `extractGenericAcademicMetadata(ctx)` and enrich with publisher-specific CSS selectors.
   - Return `pdfUrl`, `htmlFullTextUrl`, or `pdfClickSelector` from `findFullTextTargets(ctx)`.
2. Register the adapter in [`src/adapters/registry.ts`](src/adapters/registry.ts).
3. Add an offline HTML fixture test in [`tests/adapters.test.ts`](tests/adapters.test.ts) and run:
   ```bash
   pnpm run build && pnpm test
   ```

---

## 9. Troubleshooting

| Symptom | Cause & Fix |
| --- | --- |
| `auth:check` returns `status: 'auth_expired'` | Your CUHK EZproxy session timed out (typically after a few hours). Run `pnpm run auth:login`, then resume with `--resume` (or re-run `pnpm start download`). |
| `auth:check` returns `status: 'proxy_bounced'` | Check `.env` and ensure `CUHK_PROXY_PREFIX=https://easyaccess1.lib.cuhk.edu.hk/login?qurl=` (`?qurl=`, not `?url=` with encoded targets). |
| `Blocked on ... (captcha_challenge)` | The publisher (e.g., `pdcnet.org`) served a Cloudflare/bot check to headless Chromium. Re-run with `--headed`, or open that publisher's tab during `pnpm run auth:login --publishers pdcnet`. |
| `Could not download PDF ... via any Playwright strategy` | The PDF link returned a paywall page or an HTML JS PDF viewer (e.g., DBpia `pdfView.do`). Re-run that single URL with `--headed --limit 1` to check whether CUHK subscribes or if a click selector is needed. |
| `Circuit breaker tripped for domain` | The publisher returned repeated HTTP `403`/`429` or CAPTCHA challenges. Wait before retrying and use `--interval 5` or `--interval 10` in `pnpm start download`. |
| PDF saved with `"needsOcr": true` | The PDF is a scanned historical image without a text layer (common on JSTOR, ECCO, NCCO). Run an OCR tool such as `ocrmypdf` on `paper.pdf`. |
