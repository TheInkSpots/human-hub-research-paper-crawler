# Technical Design & Implementation Plan — Human Hub Research Paper Web Application (Version 2)

> **Project:** `human-hub-research-paper` (Web Library v2 — Fast DB Search, Uploads, Dark Mode & Cloud Deployment)  
> **Document Version:** 2.0  
> **Baseline:** Builds directly upon v1 (`src/server/` Fastify v5 + `web/` React 19 / Tailwind CSS v4 SPA)  
> **Target Audience:** Single-user personal academic research library — operable both locally (macOS/Docker) and globally via **Cloudflare**  
> **Core Upgrades:**
> 1. **UI Dark Mode Toggle** (`Light` / `Dark` / `System`, zero-FOUC, semantic design tokens, dark PDF reading mode)
> 2. **Keyword-Less Multi-Facet Search** (search local library & online databases by discipline, publisher, year, or author alone—without requiring keywords)
> 3. **SQLite + FTS5 Metadata & Full-Text Database** (sub-10ms BM25 search, relational author/keyword indexing, automatic JSONL migration, pluggable **Cloudflare D1** driver)
> 4. **User Paper Upload & Metadata Entry** (drag-and-drop PDF/HTML upload, automatic DOI/metadata extraction & Crossref/OpenAlex prefill, SHA-256 deduplication)
> 5. **Production Multi-Stage `Dockerfile` & Cloudflare Deployment** (Cloudflare Containers + R2 + D1 architecture, plus Docker Compose + Cloudflare Tunnel alternative)

---

## 1. Executive Summary & V1 → V2 Gap Analysis

Version 1 successfully delivered a Google Drive-inspired web library over `data/catalog.jsonl` and `data/papers/`, complete with HTTP Basic Auth, byte-range PDF streaming, OpenAlex/Crossref/Open-Access discovery, and SSE-driven background downloads. However, scaling the library to hundreds or thousands of papers and deploying it beyond `localhost` exposes five architectural limitations that Version 2 resolves:

| Capability | V1 Current State | V2 Target Architecture |
| :--- | :--- | :--- |
| **Theme / Appearance** | Light-mode only; hardcoded hex utility colors across components | Semantic CSS variables + Tailwind v4 `.dark` variant, 3-state toggle (`Light`/`Dark`/`System`), zero-FOUC bootstrap script, dark-friendly PDF reader |
| **Facet-Only Search** | `GET /api/discover` rejects empty `q` (`400`); no dedicated author/publisher local filter in UI | Keyword-less search across both Local DB and Online APIs (OpenAlex author/publisher/concept/year filters, Crossref, DOAJ, Zenodo) whenever ≥1 facet is selected |
| **Metadata & Search Engine** | In-memory linear scan over `data/catalog.jsonl` + synchronous disk reads of `fulltext.txt` | **SQLite 3 + FTS5** (`data/library.db`, WAL mode, BM25 ranking, diacritic-insensitive unicode61 tokenizer, normalized `paper_authors` & `paper_keywords` tables) + **Cloudflare D1** adapter |
| **Manual Paper Ingestion** | CLI downloads or DOI/URL import only; no local PDF upload | Multipart drag-and-drop PDF upload (`POST /api/papers/upload`), automatic DOI/PDF-header metadata inspection (`POST /api/papers/upload/inspect`), SHA-256 duplicate guard |
| **Containerization & Cloud** | Local `node dist/server/index.js` process only; filesystem-bound storage | Multi-stage `linux/amd64` `Dockerfile` (`lite` and `full-playwright` targets), pluggable `ObjectStorage` (`local` vs **Cloudflare R2**), `wrangler.jsonc` for **Cloudflare Containers** + **Cloudflare Tunnel** option |

---

## 2. System Architecture (Version 2)

```text
┌───────────────────────────────────────────────────────────────────────────────────┐
│                Cloudflare Edge (TLS + Zero Trust Access + Optional Basic Auth)    │
│  ┌─────────────────────────────────────────────────────────────────────────────┐  │
│  │  Cloudflare Worker Gateway (cloudflare/worker.ts · wrangler.jsonc)          │  │
│  │  · Routes /api/* and SPA assets to Container Durable Object                 │  │
│  │  · Optional direct edge-cached R2 Range streaming for PDFs                  │  │
│  └───────────────────────────────────────┬─────────────────────────────────────┘  │
└──────────────────────────────────────────┼────────────────────────────────────────┘
                                           ▼
┌───────────────────────────────────────────────────────────────────────────────────┐
│           Docker Container — Node.js 22 ESM + Fastify v5 (Port 3000)              │
│  ┌─────────────────────────────────────────────────────────────────────────────┐  │
│  │  React 19 SPA (web/dist/) · Dark Mode · Facet Chips · Drag-and-Drop Upload  │  │
│  └─────────────────────────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────┬──────────────────────┬──────────────────────────────┐  │
│  │ Library & Upload API  │ Facet Discovery API  │ Background Job Queue + SSE   │  │
│  │ · /api/library        │ · /api/discover      │ · /api/jobs/download         │  │
│  │ · /api/library/search │   (q optional!)      │ · /api/jobs/stream           │  │
│  │ · /api/papers/upload  │ · OpenAlex Author ID │ · Tier 1 OA HTTP (lite)      │  │
│  │ · /api/papers/:id/pdf │   & Publisher filters│ · Tier 3 Playwright (full)   │  │
│  └───────────┬───────────┴──────────┬───────────┴──────────────┬───────────────┘  │
│              ▼                      ▼                          ▼                  │
│  ┌────────────────────────────────────┐   ┌────────────────────────────────────┐  │
│  │ MetadataStore Abstraction          │   │ ObjectStorage Abstraction          │  │
│  │ · Driver A: SQLite + FTS5 (local)  │   │ · Driver A: Local FS (data/papers) │  │
│  │ · Driver B: Cloudflare D1 (cloud)  │   │ · Driver B: Cloudflare R2 (S3 API) │  │
│  └────────────────────────────────────┘   └────────────────────────────────────┘  │
└───────────────────────────────────────────────────────────────────────────────────┘
```

### Architectural Principle: Storage & Database Drivers
Because Cloudflare Containers have **ephemeral local disks** (container filesystems reset on sleep/redeploy), V2 introduces two clean adapter interfaces so the exact same codebase runs identically in **Local/Docker Volume mode** and **Stateless Cloudflare Cloud mode**:

1. **`MetadataStore`** (`src/storage/db/types.ts`):
   - `STORAGE_DB_DRIVER=sqlite` (default): Local SQLite file (`data/library.db`) using `better-sqlite3` with WAL mode & FTS5.
   - `STORAGE_DB_DRIVER=d1`: Cloudflare D1 over REST API (or Worker RPC binding) using the identical SQLite + FTS5 SQL schema.
2. **`ObjectStorage`** (`src/storage/object-store/types.ts`):
   - `STORAGE_OBJECT_DRIVER=local` (default): Local filesystem (`data/papers/<year>/<slug>/...`).
   - `STORAGE_OBJECT_DRIVER=r2`: Cloudflare R2 via S3-compatible SDK (`@aws-sdk/client-s3`) with native HTTP `Range` pass-through for instant PDF seeking.

---

## 3. Feature 1 — UI Dark Mode Toggle

### 3.1 Tailwind CSS v4 Class-Based Dark Mode Strategy
The frontend uses **Tailwind CSS v4** (`@import "tailwindcss";` in `web/src/styles/globals.css`). By default Tailwind v4 derives `dark:` from `prefers-color-scheme`; to support an explicit user toggle (`Light` / `Dark` / `System`), declare a custom class variant in `web/src/styles/globals.css`:

```css
@import "tailwindcss";

@custom-variant dark (&:where(.dark, .dark *));

:root {
  --bg-app: #f8fafd;
  --bg-surface: #ffffff;
  --bg-subtle: #f1f5f9;
  --bg-omnibar: #e9eef6;
  --bg-hover: #eceff4;
  --border-default: #e5e7eb;
  --border-strong: #dadce0;
  --text-primary: #1f2937;
  --text-secondary: #5f6368;
  --text-muted: #6b7280;
  --accent: #1a73e8;
  --accent-soft: #e8f0fe;
  --accent-text: #1557b0;
  --scrollbar-thumb: #d1d5db;
  color-scheme: light;
}

.dark {
  --bg-app: #131314;
  --bg-surface: #1e1f20;
  --bg-subtle: #282a2c;
  --bg-omnibar: #282a2c;
  --bg-hover: #2d2f31;
  --border-default: #333639;
  --border-strong: #444746;
  --text-primary: #e3e3e3;
  --text-secondary: #c4c7c5;
  --text-muted: #9aa0a6;
  --accent: #8ab4f8;
  --accent-soft: #1f3352;
  --accent-text: #a8c7fa;
  --scrollbar-thumb: #4b5563;
  color-scheme: dark;
}
```

### 3.2 Zero-FOUC Initialization (`web/index.html`)
To prevent a white flash when opening the app in dark mode, add a 9-line blocking inline script inside `<head>` of `web/index.html` (CSP-compatible via SHA-256 hash or `scriptSrc` allowance in `src/server/app.ts`):

```html
<script>
  (function () {
    var pref = localStorage.getItem('humanhub.theme') || 'system';
    var isDark =
      pref === 'dark' ||
      (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', isDark);
  })();
</script>
```

> **Helmet CSP Note:** In `src/server/app.ts`, either compute the exact SHA-256 hash of this static script and include it in `contentSecurityPolicy.directives.scriptSrc`, or load it as a tiny synchronous `/theme-init.js` static script from `web/public/theme-init.js` (recommended—avoids `'unsafe-inline'` completely!).

### 3.3 React Theme Hook & UI Controls (`web/src/hooks/useTheme.ts`)
- **State:** `theme: 'light' | 'dark' | 'system'` stored in `localStorage.getItem('humanhub.theme')`.
- **Media Listener:** Listens to `window.matchMedia('(prefers-color-scheme: dark)')` when `theme === 'system'` and updates `document.documentElement.classList.toggle('dark', resolved === 'dark')`.
- **UI Placement:**
  1. **Top Bar Toggle (`TopSearchBar.tsx`):** Compact icon button cycling `Light → Dark → System` (Sun / Moon / Monitor icons from `lucide-react`) with tooltip `"Theme: Dark (press Shift+D)"`.
  2. **PDF Reader Night-Tint Option (`PdfReaderModal.tsx`):** Optional `"Invert PDF"` toggle button in the modal header that applies `filter: invert(0.92) hue-rotate(180deg)` to the PDF `<iframe>` for comfortable late-night reading of white-background journal scans.
- **Component Token Migration:** Replace hardcoded light hex utilities (`bg-white`, `bg-[#F8FAFD]`, `text-[#1F2937]`, `border-[#E5E7EB]`) across `Sidebar`, `TopSearchBar`, `PaperListView`, `PaperGridView`, `RemoteResults`, `DetailsDrawer`, `QueuePanel`, and modals with semantic variables (`bg-[var(--bg-surface)]`, `text-[var(--text-primary)]`, `border-[var(--border-default)]`) or paired Tailwind `dark:` classes.

---

## 4. Feature 2 — Keyword-Less Multi-Facet Search

Users must be able to search **both** their downloaded local library and online academic databases using **only** structured facets—`discipline`, `publisher`, `year` (single year or range), or `author`—without entering any keywords in the search box.

### 4.1 Unified Validation & Query Semantics

| Search Scope | Empty `q` + No Facets | Empty `q` + ≥1 Facet (e.g. `discipline=philosophy`, `publisher=cambridge`, `yearFrom=2020`, or `author=Nussbaum`) | Non-Empty `q` + Facets |
| :--- | :--- | :--- | :--- |
| **My Library (`local`)** | Browse all downloaded papers (paginated, sorted by recent/year/citations) | Filtered SQLite query returning all matching papers (no FTS term required; sorted by user sort option) | Combined SQLite `FTS5 MATCH` + relational `WHERE` filters, ranked by BM25 |
| **Online (`online`)** | Show prompt / quick-browse presets (`Top Philosophy`, `Cambridge 2024+`, etc.) | Executes live remote query omitting full-text search param; defaults sort to `citations` (top reference papers) or `year_desc` | Executes remote search with both `search` text and structured filters |
| **Unified (`unified`)** | Browse local library | Runs filtered local query AND facet-only online discovery in parallel | Runs both local FTS5 + online discovery in parallel |

### 4.2 Backend API Changes

#### A. Local Library Endpoint (`GET /api/library` & `GET /api/library/search`)
Extend `LibraryListParams` and `LibrarySearchOptions` in `src/server/routes/library.ts`:
- Add query parameters:
  - `publishers`: CSV of publisher names/prefixes (e.g., `publishers=Cambridge,Oxford`)
  - `disciplines`: CSV of disciplines (e.g., `disciplines=history,philosophy`)
  - `author`: author name substring / token (e.g., `author=Martha Nussbaum`)
  - `yearFrom`, `yearTo`: integer year bounds (single year supported by passing `yearFrom=2022&yearTo=2022`)
  - `uploadedOnly`: optional boolean filter for user-uploaded PDFs
- Unify `GET /api/library` and `GET /api/library/search` internally onto a single `MetadataStore.queryPapers(filter)` method:
  - When `q` is empty, execute pure B-tree / index `WHERE` filtering with pagination (`LIMIT / OFFSET`) and deterministic ordering (`ORDER BY`).
  - When `q` is non-empty, `JOIN papers_fts` and order by weighted BM25 + snippet extraction.

#### B. Online Discovery Endpoint (`GET /api/discover`)
Update `src/server/routes/discover.ts` and `src/server/services/discovery-service.ts`:
1. **Relax `q` Requirement:**
   ```ts
   const queryText = typeof q.q === 'string' ? q.q.trim() : '';
   const author = typeof q.author === 'string' ? q.author.trim() : undefined;
   const hasAnyFacet = Boolean(
     disciplines.length > 0 ||
     publishers.length > 0 ||
     sources.length > 0 ||
     author ||
     yearFrom !== undefined ||
     yearTo !== undefined ||
     oaOnly,
   );

   if (!queryText && !hasAnyFacet) {
     return reply.code(400).send({
       error: 'Provide search keywords (q) or at least one filter (discipline, publisher, author, or year).',
     });
   }
   ```
2. **OpenAlex Adapter (`src/discovery/openalex.ts`):**
   - Update `SearchQuerySchema` in `src/schemas.ts` to add `author: z.string().trim().optional()` and allow `terms: z.array(z.string()).default([])` (empty array permitted when facets are present).
   - **Author Filter Resolution:** When `query.author` is provided:
     - Perform a cached lookup `GET https://api.openalex.org/authors?search=<encodeURIComponent(author)>&per-page=3&select=id,display_name,works_count` (in-memory LRU cache, TTL 1 hour).
     - Append `authorships.author.id:A1|A2|A3` to the `filter=` string.
     - If no author ID matches, fall back to `raw_author_name.search:<author>`.
   - **Keyword-Less Request Construction:** When `query.terms.length === 0`:
     - Omit the `search` query parameter completely (OpenAlex natively supports filter-only queries like `/works?filter=primary_location.source.publisher_lineage:P4310311721,concepts.id:C138885662,publication_year:2020-2026&sort=cited_by_count:desc`).
     - If `sort === 'relevance'` and `terms.length === 0`, automatically promote sort to `cited_by_count:desc` (since relevance has no meaning without search terms) and attach a UI notice: `"Sorted by citations (no keywords entered)"`.
3. **Crossref Fallback (`src/discovery/crossref.ts`):**
   - Omit `query.bibliographic` when `terms.length === 0`.
   - Pass `query.author=<author>` when `query.author` is provided.
   - Retain `filter=member:<ids>,from-pub-date:<yearFrom>-01-01,until-pub-date:<yearTo>-12-31` and `sort=is-referenced-by-count&order=desc`.
4. **Open-Access Databases (`src/discovery/open-databases.ts`):**
   - **DOAJ:** Build Lucene query combining `bibjson.author.name:"<author>"`, `bibjson.year:[<from> TO <to>]`, and optional subject keyword when `q` is empty.
   - **Zenodo:** Pass `q=creators.name:"<author>"` or `q=publication_date:[<from>-01-01 TO <to>-12-31]` with `type=publication` & `access_right=open` sorted by `mostrecent` / `bestmatch`.
   - **OpenAlex Curated OA Sources (PhilPapers, Ergo, OLH, JOAD, etc.):** Supports exact filter-only queries via `primary_location.source.id:...` + `authorships.author.id:...` + `publication_year:...`.

### 4.3 Frontend UX (`TopSearchBar.tsx` & `App.tsx`)
- Add **Author** text input (`e.g. Martha Nussbaum`) and **Local Publisher** combobox/datalist (populated from `GET /api/library/summary` publishers list) to the Filter Popover.
- Render an **Active Filter Chips Bar** directly below `TopSearchBar` whenever any facet is active:
  ```text
  Filters:  [Discipline: Philosophy ×]  [Publisher: Cambridge ×]  [Author: Nussbaum ×]  [Year: 2020–2026 ×]   Clear all
  ```
- Update `App.tsx` `handleSubmitSearch()` and `Search Now` button disabled condition from `!query.trim()` to `!query.trim() && !hasActiveFacets`.
- Add placeholder guidance: `"Search keywords — or leave blank and filter by discipline, publisher, author, or year"`.

---

## 5. Feature 3 — Metadata & Full-Text Database (SQLite + FTS5 / Cloudflare D1)

### 5.1 Technology Choice & Tradeoff Analysis

| Option | Search Speed (10k papers) | Full-Text FTS5 + BM25 | Zero Extra Infrastructure | Cloudflare Compatibility | Recommendation |
| :--- | :---: | :---: | :---: | :---: | :--- |
| Current `catalog.jsonl` | ~600–2500ms (disk reads) | No (JS regex) | Yes | No (filesystem only) | Keep as export/backup format only |
| **SQLite (`better-sqlite3`) + FTS5** | **1–8 ms** | **Native BM25 + snippets** | **Yes (single file `library.db`)** | **Yes via D1 (same SQLite dialect!)** | **Primary Local/Docker Engine** |
| **Cloudflare D1** | **15–40 ms** | **Native SQLite FTS5** | Managed on Cloudflare | **Native Cloudflare persistence** | **Primary Cloud Engine** |
| PostgreSQL / Meilisearch | 5–15 ms | Yes | Requires separate DB server | Requires external host (Neon/Supabase) | Overkill for single-user library |

> **Why SQLite + D1 is ideal:** Cloudflare D1 *is* SQLite with FTS5 support. Writing our schema and repository against standard SQLite SQL means **one schema, one query builder, and zero dialect divergence** between local Docker (`better-sqlite3`) and Cloudflare Cloud (`D1`).

### 5.2 Relational + FTS5 Schema (`src/storage/db/migrations/001_init.sql`)

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version     INTEGER PRIMARY KEY,
  applied_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS papers (
  id                TEXT PRIMARY KEY,
  doi               TEXT UNIQUE,
  title             TEXT NOT NULL,
  title_norm        TEXT NOT NULL,
  year              INTEGER,
  published_date    TEXT,
  venue             TEXT,
  volume            TEXT,
  issue             TEXT,
  pages             TEXT,
  publisher         TEXT,
  publisher_norm    TEXT,
  abstract          TEXT,
  discipline        TEXT CHECK (discipline IN ('archaeology', 'history', 'philosophy', 'humanities')),
  canonical_url     TEXT NOT NULL,
  source_database   TEXT NOT NULL,
  oa_pdf_url        TEXT,
  pdf_url           TEXT,
  html_fulltext_url TEXT,
  citation_count    INTEGER,
  openalex_id       TEXT,
  referenced_dois   TEXT NOT NULL DEFAULT '[]', -- JSON array
  local_status      TEXT NOT NULL DEFAULT 'metadata_only'
                    CHECK (local_status IN ('downloaded_pdf', 'downloaded_html', 'metadata_only')),
  is_user_uploaded  INTEGER NOT NULL DEFAULT 0,
  scraped_at        TEXT NOT NULL,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS paper_authors (
  paper_id      TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  position      INTEGER NOT NULL,
  name          TEXT NOT NULL,
  name_norm     TEXT NOT NULL,
  orcid         TEXT,
  affiliation   TEXT,
  PRIMARY KEY (paper_id, position)
);

CREATE TABLE IF NOT EXISTS paper_keywords (
  paper_id      TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  keyword       TEXT NOT NULL,
  keyword_norm  TEXT NOT NULL,
  PRIMARY KEY (paper_id, keyword_norm)
);

CREATE TABLE IF NOT EXISTS artifacts (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  paper_id            TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  format              TEXT NOT NULL CHECK (format IN ('pdf', 'html')),
  storage_backend     TEXT NOT NULL DEFAULT 'local' CHECK (storage_backend IN ('local', 'r2')),
  file_path           TEXT NOT NULL,     -- Relative local path or R2 object key
  sha256              TEXT NOT NULL,
  byte_size           INTEGER NOT NULL,
  page_count          INTEGER,
  needs_ocr           INTEGER NOT NULL DEFAULT 0,
  extracted_text_path TEXT,
  markdown_path       TEXT,
  downloaded_at       TEXT NOT NULL,
  auth_mode_used      TEXT NOT NULL
);

-- Relational indexes for instant facet-only filtering & sorting
CREATE INDEX IF NOT EXISTS idx_papers_discipline_year ON papers(discipline, year DESC);
CREATE INDEX IF NOT EXISTS idx_papers_publisher_norm  ON papers(publisher_norm);
CREATE INDEX IF NOT EXISTS idx_papers_year            ON papers(year DESC);
CREATE INDEX IF NOT EXISTS idx_papers_citations       ON papers(citation_count DESC);
CREATE INDEX IF NOT EXISTS idx_papers_local_status    ON papers(local_status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_authors_name_norm      ON paper_authors(name_norm);
CREATE INDEX IF NOT EXISTS idx_keywords_norm          ON paper_keywords(keyword_norm);
CREATE INDEX IF NOT EXISTS idx_artifacts_paper_id     ON artifacts(paper_id);
CREATE INDEX IF NOT EXISTS idx_artifacts_sha256       ON artifacts(sha256);

-- Full-Text Search (FTS5) with diacritic folding & Unicode 6.1 tokenization
CREATE VIRTUAL TABLE IF NOT EXISTS papers_fts USING fts5(
  paper_id      UNINDEXED,
  title,
  authors_text,
  abstract,
  keywords_text,
  venue,
  publisher,
  fulltext,
  tokenize = 'unicode61 remove_diacritics 2'
);
```

### 5.3 BM25 Ranked Search Query & Facet Composition

When executing a search (`q` + facets), `MetadataStore.queryPapers()` compiles parameterized SQL safely (zero SQL injection, FTS query sanitized by quoting user tokens):

```sql
SELECT
  p.*,
  bm25(papers_fts, 0.0, 10.0, 6.0, 4.0, 5.0, 2.0, 2.0, 1.5) AS rank_score,
  snippet(papers_fts, 7, '«', '»', '…', 24) AS fulltext_snippet,
  snippet(papers_fts, 3, '«', '»', '…', 24) AS abstract_snippet
FROM papers p
JOIN papers_fts ON papers_fts.paper_id = p.id
WHERE papers_fts MATCH ?
  AND (? IS NULL OR p.discipline IN (...))
  AND (? IS NULL OR p.publisher_norm LIKE ?)
  AND (? IS NULL OR p.year >= ?)
  AND (? IS NULL OR p.year <= ?)
  AND (? IS NULL OR EXISTS (
        SELECT 1 FROM paper_authors pa
        WHERE pa.paper_id = p.id AND pa.name_norm LIKE ?
      ))
ORDER BY rank_score ASC
LIMIT ? OFFSET ?;
```

- **Note on FTS5 BM25:** In SQLite FTS5, more negative `bm25()` scores indicate stronger matches (`ORDER BY rank_score ASC`). Column weights prioritize `title (10.0)` > `authors (6.0)` > `keywords (5.0)` > `abstract (4.0)` > `venue/publisher (2.0)` > `fulltext (1.5)`.
- **Facet-Only Fast Path:** When `q` is empty, skip the `JOIN papers_fts` entirely—SQLite uses `idx_papers_discipline_year`, `idx_papers_publisher_norm`, and `idx_authors_name_norm` directly in < 2 ms!
- **Summary Facets (`GET /api/library/summary`):** Computed via fast `GROUP BY` SQL aggregates (`COUNT(*)`, `SUM(byte_size)`, top publishers, years, keywords) rather than iterating JS objects in memory.

### 5.4 Automatic Migration & CLI Interoperability
1. **Zero-Downtime Startup Migration (`src/storage/db/migrator.ts`):**
   - Runs `001_init.sql` idempotently on boot.
   - If `papers` table is empty and `data/catalog.jsonl` exists, automatically imports every `CatalogEntry`, reads any existing `fulltext.txt` / `fulltext.md` into `papers_fts`, and logs `Migrated N papers from catalog.jsonl → library.db`.
2. **CLI Synchronization:**
   - Update `PaperRepository` (`src/storage/repository.ts`) to delegate persistence to `MetadataStore` while optionally keeping `catalog.jsonl` as an exportable mirror (`pnpm start db export-jsonl`, `pnpm start db reindex`).
   - Because SQLite WAL supports concurrent readers + serialized writers across CLI and Web processes on the same machine, CLI crawls become visible to the Web UI immediately without `catalog.jsonl` atomic rewrite races.

---

## 6. Feature 4 — User Paper Upload & Metadata Input

### 6.1 End-to-End Upload & Auto-Prefill Flow

```text
User drags PDF into UploadPaperModal
        │
        ▼ (Step 1 — Optional Instant Inspection)
POST /api/papers/upload/inspect (multipart file)
  1. Verify %PDF- magic bytes + size <= 100 MB
  2. Compute SHA-256 → check artifacts.sha256 for existing duplicate
  3. Extract PDF Info dictionary + first 2 pages text via `unpdf`
  4. Scan first 2 pages for DOI regex (10.xxxx/...)
  5. If DOI found → auto-enrich via Crossref / OpenAlex / DataCite
  6. Return { duplicateOf?, sha256, pageCount, detectedDoi, suggestedMetadata }
        │
        ▼ (Step 2 — User Reviews / Edits Metadata Form)
User edits Title, Authors, Year, Discipline, Publisher, Venue, DOI, Keywords, Abstract
        │
        ▼ (Step 3 — Commit & Index)
POST /api/papers/upload (multipart: file + metadata JSON)
  1. Re-validate %PDF- magic bytes & Zod UploadMetadataSchema
  2. Resolve paperId: `doi:<normalized>` (if DOI given) or `upload:<sha256.slice(0,16)>`
  3. Save PDF to ObjectStorage (`papers/<year|undated>/<slug>/paper.pdf`)
  4. Extract full text via `unpdf` → save `fulltext.txt`, detect `needsOcr`
  5. Insert into `papers`, `paper_authors`, `paper_keywords`, `artifacts`, `papers_fts`
  6. Emit SSE `library:updated` → return HTTP 201 + LibraryPaperDetailDTO
```

### 6.2 API Contracts

#### `POST /api/papers/upload/inspect`
- **Content-Type:** `multipart/form-data` (`file`: `.pdf` up to `100 MB`).
- **Response (`200 OK`):**
  ```json
  {
    "sha256": "a3f19c...",
    "byteSize": 2418912,
    "pageCount": 24,
    "needsOcr": false,
    "duplicateOf": null,
    "detectedDoi": "10.1017/S0003598X0004905X",
    "suggested": {
      "title": "Bronze Age Trade Networks in the Eastern Mediterranean",
      "authors": [{ "name": "Jane Doe" }],
      "year": 2021,
      "venue": "Antiquity",
      "publisher": "Cambridge University Press",
      "discipline": "archaeology",
      "abstract": "...",
      "keywords": ["Bronze Age", "trade"]
    }
  }
  ```

#### `POST /api/papers/upload`
- **Content-Type:** `multipart/form-data`:
  - `file`: Binary PDF (or HTML) file.
  - `metadata`: JSON string validated by `UploadPaperMetadataSchema`:
    ```ts
    const UploadPaperMetadataSchema = z.object({
      title: z.string().trim().min(1).max(600),
      authors: z.array(z.object({
        name: z.string().trim().min(1),
        orcid: z.string().trim().optional(),
        affiliation: z.string().trim().optional(),
      })).default([]),
      year: z.number().int().min(1450).max(2100).optional(),
      discipline: DisciplineSchema.default('humanities'),
      publisher: z.string().trim().max(300).optional(),
      venue: z.string().trim().max(300).optional(),
      volume: z.string().trim().max(40).optional(),
      issue: z.string().trim().max(40).optional(),
      pages: z.string().trim().max(60).optional(),
      doi: z.string().trim().optional(),
      canonicalUrl: z.string().url().optional(),
      abstract: z.string().trim().max(20_000).optional(),
      keywords: z.array(z.string().trim().min(1)).default([]),
      overwriteDuplicate: z.boolean().default(false),
    });
    ```
- **Error Handling:**
  - `400 Bad Request`: Invalid magic bytes (not a real PDF), invalid JSON metadata, or Zod validation failure.
  - `409 Conflict`: Identical `sha256` or `doi` already has a downloaded PDF (returns `{ error, existingPaperId }` so the UI can offer **"Open Existing Paper"**).
  - `413 Payload Too Large`: Exceeds configured `WEB_MAX_UPLOAD_MB` (default `100 MB`).

### 6.3 Security Controls for User Uploads
- Register `@fastify/multipart` with hard limits: `{ fileSize: 100 * 1024 * 1024, files: 1, fields: 10 }`.
- **Never trust `filename` or `Content-Type` header:** Always derive storage path from sanitized `slugify(title)` + `paperId` and validate raw buffer magic bytes (`%PDF-` for PDFs; UTF-8 HTML sanitization if HTML).
- Stream uploads to a temporary buffer/file, verify SHA-256 & magic bytes before persisting to `ObjectStorage`.
- Serve PDFs with `Content-Disposition: inline; filename="..."`, `X-Content-Type-Options: nosniff`, and strict Helmet CSP.

### 6.4 Frontend Upload UX (`web/src/components/UploadPaperModal.tsx`)
- **Entry Points:**
  1. Left Sidebar `+ New` CTA split/menu: **"Upload PDF"** and **"Import DOI / URL"**.
  2. Full-window **Drag-and-Drop Overlay** when dragging a `.pdf` file over the library window.
- **Modal Layout:**
  - Dropzone showing filename, file size, page count, and auto-extraction badge (`"Auto-filled from DOI 10.1017/..."` or `"Duplicate detected — Open existing"`).
  - Clean two-column metadata form:
    - **Title** (required)
    - **Authors** (comma/semicolon or chip input, e.g. `Martha Nussbaum, Amartya Sen`)
    - **Year** & **Discipline** (`History` / `Archaeology` / `Philosophy` / `Humanities`)
    - **Publisher** (with autocomplete suggestions from existing library publishers) & **Venue / Journal**
    - **DOI** (with inline `"Lookup DOI"` button that calls `POST /api/discover/resolve` to auto-fill remaining fields even if PDF didn't contain a detectable DOI)
    - **Keywords** (comma-separated tag chips)
    - **Abstract** (collapsible textarea)
  - Upload progress bar (`XMLHttpRequest` or `fetch` with optimistic status) → opens newly indexed paper in Details Drawer immediately upon completion.

---

## 7. Feature 5 — Dockerfile & Cloudflare Deployment Architecture

### 7.1 Crucial Cloudflare Architecture Considerations

Before containerizing for Cloudflare, three platform realities must be accounted for in the design:

1. **Ephemeral Container Disks on Cloudflare Containers:**  
   Cloudflare Containers run standard `linux/amd64` Docker images fronted by a Cloudflare Worker, **but container local disks are ephemeral** (reset whenever the container scales to zero, restarts, or redeploys). Storing `data/library.db` or `data/papers/*.pdf` *only* inside container local disk would cause data loss on restart.
   - **Solution:** Pair the container with **Cloudflare R2** (for PDFs/text artifacts) + **Cloudflare D1** (for metadata + FTS5) — OR run Docker on a persistent host behind **Cloudflare Tunnel (`cloudflared`)**.
2. **Playwright/Chromium Image Size & Memory:**  
   Bundling Chromium adds ~600 MB to the Docker image and requires `>= 1–2 GB` RAM (`standard-1` or `standard-2` Cloudflare Container instance).
   - **Solution:** Provide a **multi-target `Dockerfile`** with two final targets:
     - `runtime-lite` (~220 MB, Node 22 slim, zero Chromium) — fast cold starts (< 2s), full Library + SQLite/D1 + R2 + Upload + OpenAlex/Crossref/Open-Access Tier 1 HTTP downloads.
     - `runtime-full` (~900 MB, includes Playwright Chromium) — enables JS-rendered publisher crawling inside `standard-2` containers or self-hosted Docker Compose.
3. **CUHK Institutional Login (`auth/cuhk-state.json`) in the Cloud:**  
   CUHK Microsoft Entra / Duo 2FA requires interactive browser login and cookies expire periodically.
   - **Recommended Hybrid Workflow:** Use the Cloudflare deployment 24/7 for **reading, searching, uploading PDFs, and zero-login Open-Access downloads**. When acquiring paywalled CUHK articles, run `pnpm start download ...` locally on your laptop (where interactive 2FA works cleanly) pointed at the **same Cloudflare D1 + R2 credentials** (`STORAGE_DB_DRIVER=d1`, `STORAGE_OBJECT_DRIVER=r2`), so every downloaded CUHK paper appears instantly in your Cloudflare web library!

---

### 7.2 Deployment Topology Comparison

| Dimension | Option A: Cloudflare Containers + R2 + D1 (Serverless Cloud) | Option B: Docker Compose + Cloudflare Tunnel (`cloudflared`) |
| :--- | :--- | :--- |
| **Where Docker runs** | Cloudflare's global edge container network (`linux/amd64`) | Your Mac / home NAS / low-cost VPS (e.g. Hetzner / DigitalOcean) |
| **Persistence** | **Cloudflare D1** (metadata + FTS5) + **Cloudflare R2** (PDFs) | Local Docker named volumes (`./data`, `./auth`) — zero R2/D1 setup needed |
| **Public HTTPS & Auth** | Cloudflare Worker + **Cloudflare Access** + HTTP Basic Auth | Outbound **Cloudflare Tunnel** + **Cloudflare Access** + HTTP Basic Auth |
| **Cold Start / Scaling** | Scales to zero when idle (`sleepAfter: '15m'`) | Always-on (zero cold start) |
| **CUHK Interactive 2FA** | Sync via local CLI → shared D1 + R2 | Direct local `auth/cuhk-state.json` mount |
| **Best For** | Zero-server maintenance, always reachable from anywhere | Keeping full local filesystem + Playwright + CUHK 2FA on own hardware |

Both options use the **exact same `Dockerfile`**.

---

### 7.3 Production Multi-Stage `Dockerfile`

```dockerfile
# syntax=docker/dockerfile:1.7

# ─── Stage 1: Base Node 22 + pnpm ────────────────────────────────────────────
FROM node:22-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@12.28.0 --activate
WORKDIR /app

# ─── Stage 2: Build Backend (TypeScript) & Frontend (Vite React SPA) ─────────
FROM base AS builder

# Native build tools needed only if compiling better-sqlite3 on this architecture
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

# Install root workspace dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-root,target=/pnpm/store \
    pnpm install --frozen-lockfile

# Install frontend dependencies
COPY web/package.json web/pnpm-lock.yaml web/pnpm-workspace.yaml ./web/
RUN --mount=type=cache,id=pnpm-web,target=/pnpm/store \
    pnpm --dir web install --frozen-lockfile

# Copy source and build both backend and SPA
COPY tsconfig.json ./
COPY src ./src
COPY web ./web
RUN pnpm run build && pnpm run build:web

# Prune devDependencies for lean runtime copy
RUN pnpm prune --prod

# ─── Stage 3A: Lean Cloud Runtime (Default — Ideal for Cloudflare Containers) ─
FROM node:22-bookworm-slim AS runtime-lite
WORKDIR /app

ENV NODE_ENV=production
ENV WEB_HOST=0.0.0.0
ENV WEB_PORT=3000
ENV WEB_PLAYWRIGHT_ENABLED=false
ENV DATA_DIR=/app/data
ENV AUTH_DIR=/app/auth

# Create non-root runtime directories
RUN mkdir -p /app/data/papers /app/auth && chown -R node:node /app

COPY --from=builder --chown=node:node /app/package.json ./
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/web/dist ./web/dist

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/server/index.js"]

# ─── Stage 3B: Full Runtime with Playwright Chromium (Optional Heavy Target) ──
FROM runtime-lite AS runtime-full
USER root
ENV WEB_PLAYWRIGHT_ENABLED=true
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

RUN npx playwright install --with-deps chromium \
    && chown -R node:node /ms-playwright \
    && rm -rf /var/lib/apt/lists/*

USER node
```

#### `.dockerignore`
```gitignore
node_modules
web/node_modules
dist
web/dist
data
auth
storage
err
.git
.env
.env.*
!.env.example
*.log
```

#### Lightweight Unauthenticated Health Endpoint (`GET /api/health`)
Add an explicit allowlisted route in `src/server/middleware/basic-auth.ts` and `src/server/routes/system.ts` returning `{ ok: true, db: 'sqlite' | 'd1', storage: 'local' | 'r2', uptimeSec }` without exposing any library data, so Docker `HEALTHCHECK` and Cloudflare Container readiness probes pass without credentials.

---

### 7.4 Cloudflare Containers Configuration (`wrangler.jsonc` & `cloudflare/worker.ts`)

#### `wrangler.jsonc`
```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "human-hub-library",
  "main": "cloudflare/worker.ts",
  "compatibility_date": "2025-05-01",
  "compatibility_flags": ["nodejs_compat"],

  "containers": [
    {
      "class_name": "HumanHubContainer",
      "image": "./Dockerfile",
      "max_instances": 1,
      "instance_type": "standard-1"
    }
  ],

  "durable_objects": {
    "bindings": [
      {
        "name": "HUMAN_HUB_CONTAINER",
        "class_name": "HumanHubContainer"
      }
    ]
  },

  "migrations": [
    {
      "tag": "v1",
      "new_sqlite_classes": ["HumanHubContainer"]
    }
  ],

  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "human-hub-library-db",
      "database_id": "<your-d1-database-id>"
    }
  ],

  "r2_buckets": [
    {
      "binding": "PAPERS_BUCKET",
      "bucket_name": "human-hub-papers"
    }
  ]
}
```

#### `cloudflare/worker.ts` (Thin Edge Gateway)
```ts
import { Container, getContainer } from '@cloudflare/containers';

export interface Env {
  HUMAN_HUB_CONTAINER: DurableObjectNamespace<HumanHubContainer>;
  WEB_AUTH_USER: string;
  WEB_AUTH_PASS: string;
  CF_ACCOUNT_ID: string;
  CF_D1_DATABASE_ID: string;
  CF_API_TOKEN: string;
  R2_ENDPOINT: string;
  R2_ACCESS_KEY_ID: string;
  R2_SECRET_ACCESS_KEY: string;
  R2_BUCKET_NAME: string;
}

export class HumanHubContainer extends Container<Env> {
  defaultPort = 3000;
  sleepAfter = '15m';

  override envVars = {
    NODE_ENV: 'production',
    WEB_HOST: '0.0.0.0',
    WEB_PORT: '3000',
    STORAGE_DB_DRIVER: 'd1',
    STORAGE_OBJECT_DRIVER: 'r2',
    WEB_AUTH_ENABLED: 'true',
    // Secrets injected from Worker env at runtime
  };

  override onStart() {
    console.log('[HumanHubContainer] Started');
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // Single-user personal library → pin to one singleton container instance
    const container = getContainer(env.HUMAN_HUB_CONTAINER, 'primary');
    return container.fetch(request);
  },
};
```

> **Note on Container Target & Platform:** Build and deploy for `linux/amd64` (`docker build --platform linux/amd64 --target runtime-lite -t human-hub-library:lite .` or let `wrangler deploy` build `./Dockerfile` automatically). Pin `max_instances: 1` and singleton ID `'primary'` so background download jobs and SSE streams stay pinned to the single container instance.

---

### 7.5 Alternative: Docker Compose + Cloudflare Tunnel (`docker-compose.yml`)

For zero-cost persistent deployment on a home Mac/server with full local SQLite + Playwright + CUHK support:

```yaml
services:
  library:
    build:
      context: .
      target: runtime-full   # or runtime-lite if Playwright not needed
    container_name: human-hub-library
    restart: unless-stopped
    env_file:
      - .env
    environment:
      WEB_HOST: 0.0.0.0
      WEB_PORT: 3000
      STORAGE_DB_DRIVER: sqlite
      STORAGE_OBJECT_DRIVER: local
    volumes:
      - ./data:/app/data
      - ./auth:/app/auth:ro
    ports:
      - "127.0.0.1:3000:3000"

  cloudflared:
    image: cloudflare/cloudflared:latest
    container_name: human-hub-tunnel
    restart: unless-stopped
    command: tunnel --no-autoupdate run
    environment:
      TUNNEL_TOKEN: ${CLOUDFLARE_TUNNEL_TOKEN}
    depends_on:
      library:
        condition: service_healthy
```

---

## 8. Environment Variables Summary (`.env.example` Additions)

```dotenv
# ── V2 Storage & Database Drivers ─────────────────────────────────────────────
STORAGE_DB_DRIVER=sqlite               # 'sqlite' (local/volume) | 'd1' (Cloudflare D1)
SQLITE_DB_PATH=data/library.db
STORAGE_OBJECT_DRIVER=local            # 'local' (filesystem) | 'r2' (Cloudflare R2)
WEB_MAX_UPLOAD_MB=100                  # Max single PDF upload size in MB
WEB_PLAYWRIGHT_ENABLED=true            # Set 'false' in runtime-lite containers

# ── Cloudflare D1 (Required only when STORAGE_DB_DRIVER=d1) ───────────────────
CF_ACCOUNT_ID=
CF_D1_DATABASE_ID=
CF_API_TOKEN=

# ── Cloudflare R2 (Required only when STORAGE_OBJECT_DRIVER=r2) ───────────────
R2_ENDPOINT=https://<account_id>.r2.cloudflarestorage.com
R2_BUCKET_NAME=human-hub-papers
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=

# ── Cloudflare Tunnel (Required only for docker-compose cloudflared option) ───
CLOUDFLARE_TUNNEL_TOKEN=
```

---

## 9. New Dependencies

| Package | Workspace | Purpose |
| :--- | :--- | :--- |
| `better-sqlite3` + `@types/better-sqlite3` | root | Fast synchronous SQLite 3 + FTS5 engine for local/Docker deployments |
| `@fastify/multipart` | root | Streaming `multipart/form-data` PDF upload with strict byte & file limits |
| `@aws-sdk/client-s3` | root | S3-compatible client for Cloudflare R2 PDF storage & `Range` byte streaming (lazy-loaded only when `STORAGE_OBJECT_DRIVER=r2`) |
| `@cloudflare/containers` + `wrangler` (devDep) | root (optional) | Cloudflare Containers Worker runtime & `wrangler deploy` CLI |

*(No new frontend dependencies required—Tailwind CSS v4, React 19, TanStack Query, and Lucide icons already cover dark mode, filter chips, and drag-and-drop uploads.)*

---

## 10. Phased Implementation Roadmap & Verification Plan

### Phase 1 — Database Layer & Automatic Migration (`SQLite + FTS5` + `ObjectStorage`)
1. Create `src/storage/db/types.ts`, `src/storage/db/migrations/001_init.sql`, `src/storage/db/sqlite-store.ts`, `src/storage/db/d1-store.ts`, and `src/storage/db/migrator.ts`.
2. Create `src/storage/object-store/types.ts`, `local-store.ts`, and `r2-store.ts` (with `getStream(key, range)` supporting HTTP `206 Partial Content`).
3. Wire `PaperRepository` and `LibraryService` to use `MetadataStore` + `ObjectStorage`; run automatic one-time import from `data/catalog.jsonl` on boot.
4. Add unit & integration tests in `tests/database-store.test.ts` verifying FTS5 diacritic folding, BM25 ranking, facet-only SQL queries, SHA-256 duplicate lookup, and JSONL migration idempotency.

### Phase 2 — Keyword-Less Multi-Facet Search (Local + Online)
1. Update `SearchQuerySchema` (`src/schemas.ts`) to allow empty `terms` and add `author`.
2. Update `src/discovery/openalex.ts` (author ID resolution + filter-only queries), `src/discovery/crossref.ts`, `src/discovery/open-databases.ts`, `src/server/routes/discover.ts`, and `src/server/routes/library.ts`.
3. Update `web/src/components/TopSearchBar.tsx` and `web/src/App.tsx` with Author & Publisher filters, removable Active Filter Chips, and empty-keyword search submission.
4. Add tests verifying empty-`q` searches by discipline only, publisher only, year range only, and author only.

### Phase 3 — User Paper Upload & Metadata Entry
1. Register `@fastify/multipart` in `src/server/app.ts` and implement `POST /api/papers/upload/inspect` and `POST /api/papers/upload` in `src/server/routes/upload.ts`.
2. Build `web/src/components/UploadPaperModal.tsx` + global drag-and-drop overlay + Sidebar `+ Upload PDF` button.
3. Add tests in `tests/upload.test.ts` covering valid PDF upload, invalid magic-byte rejection (`400`), duplicate SHA-256 rejection (`409`), DOI auto-prefill, and immediate FTS5 searchability after upload.

### Phase 4 — Dark Mode UI Polish
1. Add `@custom-variant dark` and semantic CSS tokens in `web/src/styles/globals.css`, `web/public/theme-init.js` anti-FOUC script, and `web/src/hooks/useTheme.ts`.
2. Update all React components to consume dark-aware classes/tokens, add the theme toggle in `TopSearchBar.tsx`, and add the `"Invert PDF"` night-reading toggle in `PdfReaderModal.tsx`.
3. Verify contrast ratios (WCAG AA ≥ 4.5:1) across List view, Grid view, Remote results, Details drawer, Modals, and Queue logs in both Light and Dark modes.

### Phase 5 — Dockerfile & Cloudflare Deployment
1. Create `Dockerfile` (`runtime-lite` and `runtime-full`), `.dockerignore`, `GET /api/health` route, `docker-compose.yml`, `wrangler.jsonc`, and `cloudflare/worker.ts`.
2. Verify local Docker build & run:
   ```bash
   docker build --target runtime-lite -t human-hub-library:lite .
   docker run --rm -p 3000:3000 -v $(pwd)/data:/app/data human-hub-library:lite
   ```
3. Verify Cloudflare deployment readiness:
   - Provision D1 database (`wrangler d1 create human-hub-library-db`) & apply `001_init.sql`.
   - Provision R2 bucket (`wrangler r2 bucket create human-hub-papers`).
   - Set Worker secrets (`WEB_AUTH_PASS`, `CF_API_TOKEN`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`) and deploy via `wrangler deploy`.
   - Protect custom domain with **Cloudflare Access** (email OTP / GitHub SSO) as outer Zero Trust layer over HTTP Basic Auth.
