Omit `--publishers` (searches **all publishers**) and omit `--year-from` / `--year-to` (searches **all time**). Because [`handleDownload`](file:///Users/workspace/human-hub-research-paper/src/main.ts#L489-L493) requires `--query` or `--keywords` in the CLI, pass `--query "archaeology"`.

### 1. All Publishers (with CUHK EZproxy)

**Preview first (`--dry-run`):**
```bash
pnpm start download \
  --discipline archaeology \
  --query "archaeology" \
  --sort citations \
  --limit 20 \
  --interval 5 \
  --auth-mode ezproxy \
  --dry-run
```

**Run paced download (20 papers, 1 paper every 5 min ≈ 95 min total with ±15% jitter):**
```bash
pnpm start download \
  --discipline archaeology \
  --query "archaeology" \
  --sort citations \
  --limit 20 \
  --interval 5 \
  --auth-mode ezproxy
```

> **Notes:**
> - Remove `--sort citations` if you prefer relevance sorting instead of most-cited landmark papers.
> - Make sure your CUHK session is active first (`pnpm run auth:check`, or `pnpm run auth:login` if expired).

---

### 2. Free Open-Access Only (Zero University Login)

If you want only legal Open-Access PDFs across all supported free OA databases without CUHK EZproxy:
```bash
pnpm start open \
  --discipline archaeology \
  --query "archaeology" \
  --sources all \
  --limit 20 \
  --interval 5
```

# 2. See all supported free open-access research databases
pnpm start open --list-sources

# 3. Search & download legal open-access PDFs right away (zero login required!)
pnpm start open --query "Aristotle phronesis" --discipline philosophy --limit 5
pnpm start open --query "Late Bronze Age" --discipline archaeology --sources zenodo,doaj,joad,ads --limit 5

pnpm start open --list-sources

# Philosophy: searches OpenAlex OA, DOAJ, Zenodo, PhilPapers, PhilSci, Ergo, Philosophers' Imprint
pnpm start open --query "Aristotle phronesis" --discipline philosophy --limit 5

# Preview first without downloading (--dry-run)
pnpm start open --query "Aristotle phronesis" --discipline philosophy --sources doaj,zenodo,philpapers,ergo --limit 5 --dry-run

# Archaeology: targets Zenodo, DOAJ, Journal of Open Archaeology Data (JOAD), and ADS Library
pnpm start open --query "Neolithic pottery Anatolia" --discipline archaeology --sources zenodo,doaj,joad,ads --limit 5

# History & Humanities: targets Open Library of Humanities, JOHD, RDJHSS, DOAJ, Zenodo
pnpm start open --query "early modern trade" --discipline history --sources olh,johd,rdjhss,doaj,zenodo --limit 5

# Query ALL open databases at once with polite 1-minute pacing between downloads
pnpm start open --query "virtue ethics" --sources all --limit 5 --interval 1

# Download legal free versions of specific DOIs (resolves Zenodo, DataCite, Crossref & Unpaywall automatically)
pnpm start open --dois "10.3998/ergo.7956,10.5281/zenodo.22640920"

# Or download directly from open-access URLs (e.g., JSTOR Open/Free Content, Zenodo, OLH)
pnpm start open --urls "https://www.jstor.org/stable/<open-access-id>,https://zenodo.org/records/<record-id>"

# Metadata discovery only (save to data/catalog.jsonl without downloading PDFs yet)
pnpm start open --query "Stoicism ethics" --discipline philosophy --discover-only --limit 10


# 2. Log into CUHK Easy Access + 2FA once (saves cookies locally to auth/cuhk-state.json)
pnpm run auth:login --publishers yale,pdcnet,proquest,sciencedirect
pnpm run auth:check

# 3. Discover & download papers at a safe anti-bot pace (e.g. 1 paper every 5 minutes), then search locally
pnpm start download --publishers cambridge,springer --discipline history --keywords "Late Bronze Age,Mediterranean" --interval 5 --limit 3 --auth-mode ezproxy --dry-run
pnpm start search --query "aristotle phronesis" --subject philosophy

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

pnpm start download \ --publishers cambridge,oxford,springer,elsevier,brill,degruyter,muse,pdcnet,tandf,wiley,sage,uchicago \
  --discipline philosophy \
  --query "Aristotle practical wisdom phronesis" \
  --sort citations \
  --limit 20 \
  --interval 2 \
  --auth-mode ezproxy \
  --dry-run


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

# No CUHK account? Add --oa-only --auth-mode open-access-only to pace legal OA downloads by publisher
pnpm start download \
  --publishers cambridge,springer \
  --discipline history \
  --keywords "Late Bronze Age" \
  --oa-only \
  --auth-mode open-access-only \
  --interval 1 \
  --limit 3


  # History example
pnpm start discover \
  --query "Late Bronze Age Collapse Mediterranean" \
  --discipline history \
  --year-from 2015 \
  --limit 5 \
  --enrich-unpaywall \
  --download-oa

# Archaeology example filtered by specific publishers
pnpm start discover \
  --query '"Karahantepe" "Pre-Pottery Neolithic"' \
  --discipline archaeology \
  --publishers cambridge,oxford \
  --limit 5 \
  --enrich-unpaywall \
  --download-oa

# Philosophy example
pnpm start discover \
  --query "Aristotle practical wisdom phronesis" \
  --discipline philosophy \
  --limit 5 \
  --enrich-unpaywall

# Forward citation chaining ("Cited by" on an OpenAlex Work ID)
pnpm start discover --cited-by W2741809807 --limit 10

# Default humanities guides (A-Z list, Archaeology, Western History, Chinese History)
pnpm start libguides

# Or target a specific CUHK LibGuide page (e.g., Western History & Civilization)
pnpm start libguides --urls "https://libguides.lib.cuhk.edu.hk/west_his_civil"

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

  # Crawl an article page from Philosophy Online via CUHK Easy Access
# (Pass --headed if Cloudflare bot check requires interactive approval)
pnpm start crawl \
  --auth-mode ezproxy \
  --headed \
  --limit 3 \
  --urls "https://www-pdcnet-org.easyaccess1.lib.cuhk.edu.hk/collection/fshow?id=<article-id>"


  # Crawl a ProQuest / Philosopher's Index document view URL
pnpm start crawl \
  --auth-mode ezproxy \
  --limit 3 \
  --urls "https://www.proquest.com/philosophersindex/docview/<doc-id>?accountid=10371"


  # Crawl an entry or journal article from Brill / Brill's Medieval Reference Library
pnpm start crawl \
  --auth-mode ezproxy \
  --limit 3 \
  --urls "https://referenceworks.brill.com/display/entries/<entry-id>"

# Or by DOI (resolved automatically via Crossref + Unpaywall first)
pnpm start crawl \
  --auth-mode ezproxy \
  --dois "10.1163/<brill-doi>,10.1515/<degruyter-doi>"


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

# 1. Preview what will be fetched and how each URL will be routed
pnpm start crawl --from-catalog --auth-mode ezproxy --limit 5 --dry-run

# 2. Run the crawl
pnpm start crawl --from-catalog --auth-mode ezproxy --limit 5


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

## 8. CLI Command Reference

| Command | Purpose | Key Options |
| --- | --- | --- |
| `pnpm start open` | Search & download legal PDFs from **free open-access databases (no university login)** | `--query`/`-q`, `--keywords`/`-k`, `--sources`/`-s`, `--discipline`/`-d`, `--urls`, `--dois`, `--year-from`, `--year-to`, `--limit`/`-l`, `--interval`/`-i`, `--no-jitter`, `--discover-only`, `--headed`, `--dry-run`, `--list-sources` |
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
