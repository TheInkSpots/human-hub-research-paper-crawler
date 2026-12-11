# Technical Design & Implementation Plan — Human Hub Research Paper Web Application

> **Project:** `human-hub-research-paper` (Web Library & Acquisition UI)  
> **Document Version:** 1.0  
> **Target Audience:** Single-user personal academic research library (local & private self-hosted deployment)  
> **Core Stack:** React 19 + TypeScript + Vite (Frontend) · Node.js 22 ESM + Fastify v5 (Backend) · Existing Crawlee v4 / Playwright / Discovery / Storage Engine (`src/`)  
> **Design Language:** Minimalistic digital library with a Google Drive-inspired file browser, omnibar search, right-hand inspector drawer, and built-in PDF reader.

---

## 1. Executive Summary & Goals

The CLI research paper discovery, crawling, institutional authentication, and extraction engine (`src/`) is complete and verified. This document defines the technical architecture for wrapping that engine in a **single-user personal web application** that turns `data/catalog.jsonl` and `data/papers/` into a fast, minimalistic, Google Drive-like digital library.

### Primary Requirements
1. **Frontend:** React SPA (`TypeScript`, `Vite`, `Tailwind CSS`) with a minimalistic, Google Drive-inspired interface (left rail navigation, top omnibar search, grid/list document views, right-hand metadata/details drawer, inline PDF viewer).
2. **Authentication:** HTTP Basic Authentication (`admin:P@ssW0rd` configurable via `.env`) enforced across all API endpoints, PDF streams, SSE channels, and static assets, tailored for single-user private ownership.
3. **Unified Local + Remote Search:**
   - Instant full-text and metadata search across **downloaded PDFs / HTML articles** (`data/catalog.jsonl`, `fulltext.txt`, `fulltext.md`).
   - Live search across **not-yet-downloaded papers** via existing discovery providers (**OpenAlex** with automatic **Crossref** fallback, plus zero-login open repositories: **DOAJ**, **Zenodo**, **CORE**, **Unpaywall**, **PhilPapers**, **OLH**, **JOAD**, etc.).
4. **On-Demand Acquisition (Zero-Login & CUHK Institutional Access):**
   - One-click download of any remote search hit directly from the browser.
   - Automatic access routing: legal **Open Access (zero login)** downloads immediately via Tier 1 HTTP; paywalled articles route through the saved **CUHK Easy Access / Shibboleth** session (`auth/cuhk-state.json`) with live CUHK session health indicators and anti-bot pacing (`1` / `5` / `10` min per paper) for batch downloads.
5. **Backend:** Node.js 22 ESM server directly importing the existing `src/` TypeScript modules—zero duplicated scraping logic and zero Python/external microservices required.

---

## 2. System Architecture

### 2.1 High-Level Component Architecture

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                     Browser — React 19 + Vite SPA (web/)                     │
│  ┌──────────────┐  ┌──────────────────────────────┐  ┌────────────────────┐  │
│  │ Left Sidebar │  │ Top Omnibar (Local | Online) │  │ Right Details Pane │  │
│  │ · My Library │  │ · Scope & Filter Chips       │  │ · Metadata & DOI   │  │
│  │ · Disciplines│  ├──────────────────────────────┤  │ · Snippets/BibTeX  │  │
│  │ · Discover   │  │ Drive-Style Grid / List View │  │ · Artifacts & OCR  │  │
│  │ · Queue (SSE)│  │ + Built-In PDF Reader Modal  │  │ · Download / Open  │  │
│  │ · CUHK Auth  │  └──────────────┬───────────────┘  └────────────────────┘  │
│  └──────────────┘                 │ HTTP Basic Auth + JSON + Range + SSE     │
└───────────────────────────────────┼──────────────────────────────────────────┘
                                    ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│               Node.js 22 ESM Web Server (src/server/index.ts)                │
│  ┌────────────────────────────────────────────────────────────────────────┐  │
│  │ Security Layer: HTTP Basic Auth (timingSafeEqual) · IP Rate Limiter    │  │
│  │                 Helmet Headers · Path Traversal Guard · Zod Schemas    │  │
│  └───────────────────────────┬────────────────────────────────────────────┘  │
│        ┌─────────────────────┼──────────────────────┬───────────────────┐    │
│        ▼                     ▼                      ▼                   ▼    │
│  ┌───────────┐        ┌────────────┐         ┌────────────┐      ┌────────┐  │
│  │ Library   │        │ Discovery  │         │ Job Queue  │      │ Static │  │
│  │ & Stream  │        │ Service    │         │ & SSE Hub  │      │ Assets │  │
│  │ Routes    │        │ Routes     │         │ (FIFO, 1x) │      │ (dist) │  │
│  └─────┬─────┘        └─────┬──────┘         └──────┬─────┘      └────────┘  │
└────────┼────────────────────┼───────────────────────┼────────────────────────┘
         │                    │                       │ Direct ESM Imports
         ▼                    ▼                       ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                     Existing Core Engine (src/) — Reused                     │
│  · src/storage/repository.ts   (PaperRepository, atomic writes, SHA-256)     │
│  · src/storage/search.ts       (searchLocalLibrary, diacritic normalization) │
│  · src/storage/exporters.ts    (BibTeX & CSL-JSON export)                    │
│  · src/discovery/openalex.ts   (OpenAlex + Crossref 429 fallback, citations) │
│  · src/discovery/open-databases.ts (DOAJ, Zenodo, CORE, PhilPapers, OLH...)  │
│  · src/discovery/unpaywall.ts  (Legal OA PDF enrichment)                     │
│  · src/crawler/orchestrator.ts (Tier 1 OA HTTP + Tier 3 PlaywrightCrawler)   │
│  · src/crawler/paced-downloader.ts (1/5/10m anti-bot pacing + timing stats)  │
│  · src/auth/bootstrap.ts       (runAuthCheck / CUHK storageState session)    │
│  · src/extractors/pdf-text.ts  (unpdf text extraction & needsOcr detection)  │
└────────────────────────────────────┬─────────────────────────────────────────┘
                                     ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                        Local Filesystem Persistence                          │
│  · data/catalog.jsonl              Master metadata & artifact catalog        │
│  · data/papers/<year>/<slug>/      paper.pdf, metadata.json, fulltext.txt/md │
│  · data/web-jobs.json              Persisted web download job history        │
│  · auth/cuhk-state.json            CUHK Playwright storageState (chmod 0600) │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 Single-Process Deployment Model
- **Development (`pnpm run dev:web`):**
  - Backend Node.js API runs via `tsx watch src/server/index.ts` on `http://127.0.0.1:3001`.
  - Frontend Vite dev server runs on `http://127.0.0.1:5173` with Vite's reverse proxy forwarding `/api/*` to `http://127.0.0.1:3001` (including SSE keep-alive and HTTP Basic Auth headers).
- **Production (`pnpm run build:web && pnpm run start:web`):**
  - Vite compiles the React SPA into `web/dist/`.
  - Fastify serves both `/api/*` and the compiled static SPA (`web/dist/`) from a **single Node.js process** on `http://127.0.0.1:3000` (configurable via `WEB_HOST` and `WEB_PORT`).
  - SPA fallback routing serves `web/dist/index.html` for non-API `GET` routes while preserving HTTP Basic Auth protection on all routes.

---

## 3. Repository & Directory Structure

Extend the existing workspace cleanly without disturbing CLI entry points (`src/main.ts`):

```text
human-hub-research-paper/
├── src/
│   ├── main.ts                      # Existing CLI entry point (unchanged)
│   ├── config.ts                    # Extended with WebServerConfig fields
│   ├── schemas.ts                   # Shared Zod schemas (reused by server)
│   ├── adapters/ ...                # Existing publisher adapters
│   ├── auth/ ...                    # Existing CUHK auth bootstrap & proxy
│   ├── crawler/ ...                 # Existing orchestrator & paced downloader
│   ├── discovery/ ...               # Existing OpenAlex, Crossref, Open DBs
│   ├── extractors/ ...              # Existing PDF & HTML extractors
│   ├── storage/ ...                 # Existing PaperRepository & local search
│   └── server/                      # NEW — Node.js Web Backend
│       ├── index.ts                 # Fastify bootstrap, lifecycle, graceful shutdown
│       ├── config.ts                # Web-specific env parsing (WEB_PORT, WEB_AUTH_*)
│       ├── middleware/
│       │   ├── basic-auth.ts        # Constant-time Basic Auth + failed-attempt limiter
│       │   └── security.ts          # CSP, nosniff, CORS/origin checks
│       ├── services/
│       │   ├── library-service.ts   # Cached PaperRepository + fs.watch invalidation
│       │   ├── discovery-service.ts # Unified remote search + local status annotation
│       │   ├── job-manager.ts       # Single-concurrency download queue + SSE emitter
│       │   └── auth-status.ts       # Cached CUHK session health check (TTL 5m)
│       └── routes/
│           ├── library.ts           # GET /api/library, search, subjects, paper detail
│           ├── files.ts             # HTTP Range PDF streaming, text/md, BibTeX export
│           ├── discover.ts          # Remote OpenAlex/Crossref/Open-DB search
│           ├── jobs.ts              # Queue download, cancel, batch paced job, SSE
│           └── system.ts            # CUHK auth status, storage stats, trigger login
├── web/                             # NEW — React 19 + TypeScript + Vite Frontend
│   ├── index.html
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── api/
│       │   ├── client.ts            # Typed fetch wrapper & error normalization
│       │   ├── queries.ts           # TanStack Query hooks (library, discover, jobs)
│       │   └── sse.ts               # EventSource hook for real-time job updates
│       ├── components/
│       │   ├── layout/
│       │   │   ├── AppShell.tsx     # Drive 3-pane responsive shell
│       │   │   ├── Sidebar.tsx      # Left navigation rail & folder tree
│       │   │   ├── TopSearchBar.tsx # Omnibar search + scope & filter popovers
│       │   │   └── DetailsDrawer.tsx# Right-hand Drive-style metadata inspector
│       │   ├── library/
│       │   │   ├── PaperListView.tsx# Dense Drive-style table with hover actions
│       │   │   ├── PaperGridView.tsx# Minimalist card grid with cover preview
│       │   │   ├── FilterBar.tsx    # Active filter chips & sort controls
│       │   │   └── StatusBadge.tsx  # PDF / HTML / OA / CUHK / Queued pills
│       │   ├── discovery/
│       │   │   ├── RemoteResults.tsx# Online search results with 1-click download
│       │   │   ├── AcquireModal.tsx # Single or paced batch download options
│       │   │   └── ImportDoiModal.tsx # Direct DOI / URL import dialog
│       │   ├── viewer/
│       │   │   └── PdfReaderModal.tsx # Built-in PDF viewer + extracted text tab
│       │   └── queue/
│       │       └── QueuePanel.tsx   # Live download progress, pacing timer, logs
│       ├── pages/
│       │   ├── LibraryPage.tsx      # Downloaded papers browser (My Library / folders)
│       │   ├── DiscoverPage.tsx     # Remote search (Not Yet Downloaded)
│       │   └── QueuePage.tsx        # Active & historical download jobs
│       └── styles/
│           └── globals.css          # Tailwind v4 + custom minimalist Drive tokens
└── doc/
    └── web_plan.md                  # This specification
```

---

## 4. Technical Stack & Dependency Selection

### 4.1 Backend (Node.js 22 ESM)
| Concern | Package | Rationale |
| --- | --- | --- |
| HTTP Framework | `fastify` (`^5.x`) | Native TypeScript/ESM support, high-throughput streaming, low overhead, first-class plugin ecosystem. |
| Static SPA Serving | `@fastify/static` | Serves `web/dist/` cleanly with `ETag` and SPA fallback while respecting `onRequest` Basic Auth hooks. |
| Rate Limiting | `@fastify/rate-limit` | Protects Basic Auth endpoint against brute-force attempts per IP. |
| Security Headers | `@fastify/helmet` | Sets `X-Content-Type-Options`, `Referrer-Policy`, and tailored CSP for inline PDF viewing. |
| Schema Validation | `zod` (`^4.6.7`, already installed) | Reuses existing `PaperMetadataSchema`, `DisciplineSchema`, `AuthModeSchema`, `SearchSortSchema`. |
| PDF / Crawl / Search | Existing `src/*` | Zero duplication: directly imports `PaperRepository`, `searchLocalLibrary`, `searchOpenAlex`, `searchOpenDatabases`, `runPaperCrawl`, `runPacedDownload`, `runAuthCheck`. |

### 4.2 Frontend (React SPA)
| Concern | Package | Rationale |
| --- | --- | --- |
| UI Library | `react` + `react-dom` (`^19.x`) | Fast concurrent rendering for instant search filtering and smooth drawer/modal transitions. |
| Build Tool | `vite` (`^6.x`) + `@vitejs/plugin-react` | Sub-second HMR in dev; tiny optimized static bundle for Node.js serving. |
| Server State & Caching | `@tanstack/react-query` (`^5.x`) | Automatic request deduplication, stale-while-revalidate caching, optimistic job status updates, query invalidation on download completion. |
| Routing | `react-router-dom` (`^7.x`) | Bookmarkable URLs for folders (`/library?discipline=history`), searches (`/discover?q=aristotle`), and open papers (`/library/doi:...`). |
| Styling & Icons | `tailwindcss` (`^4.x`) + `lucide-react` | Minimalistic Google Drive-like spacing, crisp hairline borders, monochrome outline icons. |
| Accessible Primitives | `@radix-ui/react-dialog`, `dropdown-menu`, `tabs`, `tooltip` | Keyboard-accessible modals, popovers, and context menus without visual bloat. |
| PDF Viewing | Native browser `<iframe src="/api/papers/:id/pdf">` (Primary) + optional `pdfjs-dist` canvas viewer (Phase 2) | Native Chromium/Safari/Firefox PDF engine streams byte-ranges instantly with built-in zoom, text selection, find-in-PDF (`Cmd+F`), and zero bundle bloat; `pdfjs-dist` can optionally be added later for custom highlights or server/client thumbnail rendering. |

---

## 5. Authentication & Security Architecture

### 5.1 HTTP Basic Authentication (`admin:P@ssW0rd`)
Because this is a **single-user personal web application**, HTTP Basic Auth provides zero-friction, stateless browser authentication with native support for `<iframe>` PDF loading, `<a download>`, and `EventSource` (SSE)—all without cookie/CSRF/JWT complexity.

#### Configuration (`.env`)
```env
# Web application server settings
WEB_HOST=127.0.0.1
WEB_PORT=3000
WEB_AUTH_ENABLED=true
WEB_AUTH_USER=admin
WEB_AUTH_PASS=P@ssW0rd
```
> **Credential Hygiene Rule:** Never commit real production passwords to Git. `.env` is already gitignored at root; `.env.example` should only hold placeholder values (`WEB_AUTH_USER=admin`, `WEB_AUTH_PASS=change-me`).

#### Constant-Time Verification Middleware (`src/server/middleware/basic-auth.ts`)
To prevent timing attacks and handle Unicode/special characters (`@`, `:`) cleanly:

```ts
import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';

function sha256Buf(value: string): Buffer {
    return createHash('sha256').update(value, 'utf8').digest();
}

function safeEqual(a: string, b: string): boolean {
    return timingSafeEqual(sha256Buf(a), sha256Buf(b));
}

export function createBasicAuthHook(expectedUser: string, expectedPass: string) {
    return async function basicAuthHook(
        request: FastifyRequest,
        reply: FastifyReply,
    ): Promise<void> {
        const header = request.headers.authorization;
        if (!header || !header.startsWith('Basic ')) {
            reply
                .code(401)
                .header('WWW-Authenticate', 'Basic realm="Human Hub Research Library", charset="UTF-8"')
                .send({ error: 'Authentication required' });
            return reply;
        }

        const decoded = Buffer.from(header.slice(6).trim(), 'base64').toString('utf8');
        const colonIdx = decoded.indexOf(':');
        if (colonIdx === -1) {
            reply
                .code(401)
                .header('WWW-Authenticate', 'Basic realm="Human Hub Research Library", charset="UTF-8"')
                .send({ error: 'Malformed Basic credentials' });
            return reply;
        }

        const user = decoded.slice(0, colonIdx);
        const pass = decoded.slice(colonIdx + 1);

        if (!safeEqual(user, expectedUser) || !safeEqual(pass, expectedPass)) {
            reply
                .code(401)
                .header('WWW-Authenticate', 'Basic realm="Human Hub Research Library", charset="UTF-8"')
                .send({ error: 'Invalid credentials' });
            return reply;
        }
    };
}
```

### 5.2 Defense-in-Depth Guardrails
1. **Brute-Force Protection:** Apply `@fastify/rate-limit` specifically to `401` responses (e.g., max 10 failed auth attempts per 15 minutes per IP) while keeping authenticated library requests generous (300 req/min).
2. **Transport Encryption (HTTPS):**
   - Localhost default: bind to `127.0.0.1` so credentials never traverse the network.
   - Remote / LAN access: **mandatory TLS termination** via Caddy, Nginx, Tailscale Serve (`tailscale serve --https=443 http://127.0.0.1:3000`), or Cloudflare Tunnel, because Basic Auth transmits Base64-encoded credentials in headers.
3. **Zero Path Traversal on File Endpoints:**
   - Endpoints NEVER accept raw file paths (no `?path=...`).
   - All artifact access resolves strictly via `paperId` → `PaperRepository.getEntry(paperId)` → `path.resolve(config.dataDir, artifact.filePath)` → assert `resolvedPath.startsWith(config.papersDir + path.sep)`.
4. **CUHK Cookie Isolation:** `auth/cuhk-state.json` is strictly server-side (`chmod 0600`). The web frontend never receives raw CUHK cookies or Playwright storage state—only a boolean health status (`ok`, `proxied`, `checkedAt`, `reason`).
5. **Security Headers:**
   - `X-Content-Type-Options: nosniff`
   - `X-Frame-Options: SAMEORIGIN` (allows same-origin `<iframe src="/api/papers/:id/pdf">` while blocking clickjacking)
   - `Content-Security-Policy: default-src 'self'; frame-src 'self' blob:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'`

---

## 6. UI / UX Design Specification (Minimalistic Google Drive Library)

### 6.1 Visual Design Language
- **Aesthetic Direction:** Quiet, distraction-free archival utility modeled on Google Drive's spatial efficiency. High information density without clutter; typography and paper metadata take center stage.
- **Color Palette (Light Mode Default, Optional System Dark Mode):**
  - Shell / Sidebar surface: `#F8FAFD` (soft cool neutral, like Drive's chrome)
  - Document canvas / Cards: `#FFFFFF` with `1px solid #E5E7EB` hairline borders
  - Primary text: `#1F2937` · Secondary metadata: `#5F6368` · Muted captions: `#9AA0A6`
  - Primary accent (active folder, focus ring, primary CTA): `#1A73E8` (hover `#1557B0`, soft pill tint `#E8F0FE`)
  - Semantic status pills (subtle pastel backgrounds, dark readable ink):
    - `Downloaded PDF`: Emerald (`#E6F4EA` / `#137333`)
    - `HTML Only`: Sky (`#E8F0FE` / `#1967D2`)
    - `Open Access (Free)`: Teal (`#E4F7FB` / `#007B83`)
    - `CUHK Required`: Indigo (`#EEF2FF` / `#3730A3`)
    - `Downloading / Paced Wait`: Amber (`#FEF7E0` / `#B06000`)
    - `Auth Expired / Error`: Rose (`#FCE8E6` / `#C5221F`)
- **Typography:** System UI / `Inter` for clean UI chrome (`13px–14px` dense list rows), `JetBrains Mono` / monospace for DOIs, SHA-256 hashes, and BibTeX blocks.

### 6.2 Three-Pane Google Drive Layout Blueprint

```text
┌───────────────────────────────────────────────────────────────────────────────┐
│ [≡] Human Hub   │ 🔍 [ Local ▾ ] Search papers, authors, full text...    [⚙] │ [List|Grid] [ⓘ] │
├─────────────────┼─────────────────────────────────────────────────────────────┼─────────────────┤
│ [+ Import / Add]│ Breadcrumb: My Library > History                    142 PDFs│ Paper Details   │
│                 │ Chips: [Year: 2015–2026 ×] [Format: PDF ×] [Sort: Recent ▾] │ ─────────────── │
│ 📂 My Library   │                                                             │ (2024) Bronze   │
│   ├ History (48)│  TITLE & AUTHORS                 YEAR  PUB    CITES  STATUS │ Age Trade...    │
│   ├ Archaeol(39)│ ─────────────────────────────────────────────────────────── │                 │
│   ├ Philos. (41)│ 📄 Time in Ancient Historiog...  1966  Wiley    65  [PDF ✓] │ [ Open PDF ]    │
│   └ Humanit.(14)│    Arnaldo Momigliano                                       │ [ Copy BibTeX ] │
│                 │ 📄 Thales – the 'first philos... 2022  T&F      27  [PDF ✓] │                 │
│ 🌐 Discover     │    M. Frede                                                 │ DOI: 10.2307/.. │
│   (Not Downloaded)📄 De-colonizing Historiog...    2018  Brill    20  [OA ⬇]  │ Venue: History  │
│                 │    S. T. Smith                       (hover: Download now)  │ & Theory        │
│ ⏳ Download Queue                                                             │ Size: 2.4 MB    │
│   (1 running)   │ 📄 Exploratory experimentation   2016  Elsev.   27  [CUHK⬇] │ Pages: 24       │
│                 │    F. Steinle                                               │                 │
│ ─────────────── │                                                             │ Matched Snippet:│
│ 🟢 CUHK Active  │                                                             │ "...historiog-  │
│ 142 PDFs · 418MB│                                                             │ raphy and..."   │
│ [Export BibTeX] │                                                             │                 │
└─────────────────┴─────────────────────────────────────────────────────────────┴─────────────────┘
```

### 6.3 Core Interaction Flows

1. **Omnibar Dual-Scope Search:**
   - **Scope Selector inside the search bar:**
     - `My Library` (default): Debounced (`200ms`) call to `GET /api/library/search` searching titles, authors, keywords, abstracts, and extracted `fulltext.txt`/`fulltext.md` with diacritic-insensitive matching (`phronesis` matches `Phronēsis`) and highlighted snippets.
     - `Search Online`: Calls `GET /api/discover` against **OpenAlex + Crossref fallback** (all publishers) or **Free Open-Access Databases** (`DOAJ`, `Zenodo`, `CORE`, `PhilPapers`, `OLH`, `JOAD`, etc.).
     - `Both (Unified)` tab: Shows **In Your Library** matches first, followed by **Available Online (Not Yet Downloaded)** results below a clean divider.
   - **Advanced Filter Popover (`⚙` button inside search bar, matching Drive's search options):**
     - Discipline (`History`, `Archaeology`, `Philosophy`, `Humanities`)
     - Publishers multi-select (all 12 built-in presets: Cambridge, Oxford, Springer, Elsevier, Brill, De Gruyter, MUSE, PDCNet, T&F, Wiley, SAGE, UChicago)
     - Open-Access Sources multi-select (for `Open` mode: DOAJ, Zenodo, CORE, PhilPapers, OLH, JOAD, ADS, etc.)
     - Publication Year range (`From` – `To`)
     - Sort order (`Relevance`, `Top Cited`, `Newest`)
     - Access filter (`All`, `Free Open Access Only`)
2. **Drive-Style File Actions (Single-Click Select, Double-Click Open):**
   - **Single-click** any row/card: selects it and populates the Right Details Drawer with metadata, abstract, matched snippets, artifact files, and citation export.
   - **Double-click** a downloaded paper: opens the **Full-Screen PDF Reader Modal** immediately (or Markdown reader if HTML-only).
   - **Multi-select checkboxes** on remote search results: enables a floating Google Drive-style action bar (`N selected · [Download Selected (Paced 1 / 5 / 10 min)] · [Save Metadata Only]`).
3. **One-Click Acquisition for Not-Yet-Downloaded Papers:**
   - Each remote result displays an intelligent primary button based on server-computed availability:
     - Already local → **`Open PDF`** (green)
     - Direct `oaPdfUrl` or open repo → **`Download (Free OA)`** (teal — zero login, instant Tier 1 HTTP)
     - Paywalled + CUHK Active → **`Download (CUHK)`** (indigo — routes via CUHK EZproxy / Shibboleth)
     - Paywalled + CUHK Expired → **`CUHK Login Required`** (amber — opens helper dialog with live auth check & retry button, plus a fallback **`Try Free OA Lookup (Unpaywall)`** button)
4. **Live Download Queue & Pacing Monitor:**
   - Bottom-right collapsible toast/mini-drawer (like Google Drive's upload progress box) + dedicated `/queue` page.
   - Shows live stage (`Resolving DOI` → `Checking OA` → `Downloading PDF` → `Verifying %PDF-` → `Extracting Text`), per-paper elapsed time, anti-bot wait countdown (`Next paper in 04:32`), and a **Cancel** button (`POST /api/jobs/:id/cancel`).
   - When a job completes, TanStack Query automatically invalidates `['library']` and `['discover']` queries so the row flips smoothly from `[Download]` to `[PDF ✓ Open]`.

---

## 7. Backend API Specification (Node.js / Fastify)

All endpoints live under `/api/v1` (aliased at `/api`) and require HTTP Basic Auth. All request/response payloads are validated with Zod.

### 7.1 Library & Local Search Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/library` | List papers in `data/catalog.jsonl` with pagination, sorting (`recent`, `year_desc`, `citations_desc`, `title_asc`), and folder filters (`discipline`, `publisher`, `yearFrom`, `yearTo`, `format=pdf\|html`, `downloadedOnly=true`). |
| `GET` | `/api/library/search` | Full-text + metadata search delegating directly to [`searchLocalLibrary`](../src/storage/search.ts). Params: `q`, `keywords`, `subjects`, `author`, `yearFrom`, `yearTo`, `format`, `includeFullText`, `matchAny`, `downloadedOnly`, `limit`. Returns ranked hits with `score`, `matchedFields`, and `snippets[]`. |
| `GET` | `/api/library/summary` | Sidebar folder counts & facets via [`summarizeLibrarySubjects`](../src/storage/search.ts): total downloaded PDFs, HTML-only count, total storage bytes, discipline counts, publisher counts, year histogram, top 30 keywords. |
| `GET` | `/api/papers/:id` | Detailed single `CatalogEntry` (`metadata`, `artifacts`, available file flags, BibTeX string, CSL-JSON object). Note: `:id` is URL-encoded canonical ID (e.g., `doi%3A10.1017%2Fs0003598x24000123`). |
| `PATCH` | `/api/papers/:id` | Optional personal library curation: update `discipline`, add/remove custom `keywords`/tags, or attach personal reading notes (stored atomically via `PaperRepository`). |
| `POST` | `/api/papers/:id/extract` | Re-run [`extractPdfTextFromFile`](../src/extractors/pdf-text.ts) on demand and refresh `fulltext.txt`, `pageCount`, and `needsOcr`. |
| `DELETE` | `/api/papers/:id` | Remove paper artifacts and catalog entry (requires explicit `?confirm=true` query param). |

### 7.2 Secure File Streaming & Export Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/papers/:id/pdf` | Streams `paper.pdf` with full **HTTP `206 Partial Content` Range support**, `Accept-Ranges: bytes`, `Content-Type: application/pdf`, `ETag: "<sha256>"`, `Cache-Control: private, max-age=86400`, and `Content-Disposition: inline; filename="<slug>.pdf"` (or `attachment` if `?download=1`). |
| `GET` | `/api/papers/:id/text` | Returns extracted PDF plain text (`fulltext.txt`) as `text/plain; charset=utf-8`. |
| `GET` | `/api/papers/:id/markdown` | Returns structured HTML-to-Markdown full text (`fulltext.md`) as `text/markdown; charset=utf-8`. |
| `GET` | `/api/export/bibtex` | Streams complete or filtered (`?ids=...` or `?discipline=...`) BibTeX export using [`exportCatalogToFiles`](../src/storage/exporters.ts) / `toBibTeX()`. |
| `GET` | `/api/export/csl-json` | Streams Zotero-ready CSL-JSON export. |

### 7.3 Remote Discovery Endpoints (Not-Yet-Downloaded Papers)

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/discover` | Searches remote scholarly databases and annotates every result against the local catalog. |
| `GET` | `/api/discover/presets` | Returns built-in publisher presets (`PUBLISHER_PRESETS`) and open-access database presets (`OPEN_DATABASE_PRESETS`) to populate frontend filter menus dynamically. |
| `POST` | `/api/discover/resolve` | Resolves a pasted DOI or URL (`resolveOpenDoi` / `resolveDoiViaCrossref` + `lookupUnpaywall`) into a previewable `RemotePaperCandidate` before downloading. |

#### `GET /api/discover` Query Parameters
- `q` (required): Search query string
- `mode`: `all` (default: OpenAlex + Crossref fallback) | `open` (zero-login open databases via `searchOpenDatabases`)
- `publishers`: Comma-separated publisher presets (for `mode=all`)
- `sources`: Comma-separated open DB IDs (for `mode=open`, e.g., `doaj,zenodo,openalex-oa,philpapers,olh,joad`)
- `disciplines`: Comma-separated disciplines (`history,archaeology,philosophy,humanities`)
- `sort`: `relevance` | `citations`
- `yearFrom`, `yearTo`: Optional integer year bounds
- `oaOnly`: `true` | `false`
- `limit`: `1–50` (default `20`)

#### Annotated Remote Candidate DTO (`RemotePaperCandidate`)
```ts
export interface RemotePaperCandidate {
    paper: PaperMetadata;
    localStatus: 'downloaded_pdf' | 'downloaded_html' | 'metadata_only' | 'not_downloaded';
    /** Server-evaluated acquisition path for this paper */
    accessStrategy: 'open_access' | 'cuhk_institutional' | 'needs_unpaywall_check';
    /** True if the paper can be downloaded right now given current CUHK auth state */
    canDownloadNow: boolean;
    /** Optional explanation shown on disabled/warning CTA */
    blockedReason?: 'cuhk_session_expired' | 'cuhk_not_configured';
}
```

### 7.4 Download Queue, Pacing & Real-Time SSE Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/jobs/download` | Enqueues 1 paper (instant) or N papers (paced anti-bot schedule) for download. Automatically selects `open-access-only` for OA targets and `ezproxy` for paywalled targets when CUHK session is active. |
| `GET` | `/api/jobs` | Lists active, queued, and recent historical download jobs (latest 50). |
| `GET` | `/api/jobs/:jobId` | Returns detailed state, per-paper timing breakdown, and log tail for a specific job. |
| `POST` | `/api/jobs/:jobId/cancel` | Aborts a running/waiting job cleanly via `AbortController` (interrupting any active pacing sleep immediately). |
| `GET` | `/api/jobs/stream` | **Server-Sent Events (`text/event-stream`)** pushing real-time job lifecycle events (`job:created`, `job:progress`, `job:paper_done`, `job:pacing_wait`, `job:completed`, `job:auth_expired`, `job:failed`, plus `25s` heartbeat comments). |

#### `POST /api/jobs/download` Request Body
```ts
const DownloadJobRequestSchema = z.object({
    targets: z.array(z.object({
        paper: PaperMetadataSchema.optional(),
        url: z.string().url().optional(),
        doi: z.string().optional(),
        discipline: DisciplineSchema.optional(),
    })).min(1).max(25),
    /** 'auto' picks open-access-only for OA papers and ezproxy for paywalled papers */
    authPreference: z.enum(['auto', 'open-access-only', 'ezproxy', 'shibboleth']).default('auto'),
    /** Pacing interval in minutes when targets.length > 1 (default: 1, supports 1 | 5 | 10) */
    intervalMinutes: z.number().min(0).max(30).default(1),
    jitter: z.boolean().default(true),
    /** If true, only save metadata to catalog.jsonl without downloading files */
    metadataOnly: z.boolean().default(false),
});
```

### 7.5 System & CUHK Session Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/system/auth-status` | Returns cached CUHK session status (`{ ok, proxied, status, reason, checkedAt, authStateExists }`). Pass `?refresh=1` to force a live [`runAuthCheck`](../src/auth/bootstrap.ts) probe. |
| `POST` | `/api/system/auth-login` | *(Localhost-only safeguard: only enabled when `WEB_HOST=127.0.0.1` and `ALLOW_WEB_AUTH_BOOTSTRAP=true`)* Spawns a headed Playwright CUHK 2FA login browser window on the local machine (`runAuthLogin`) so the user can complete 2FA without leaving the web workflow; otherwise returns CLI instructions (`pnpm run auth:login`). |
| `GET` | `/api/system/health` | Basic liveness check + catalog count + active job count. |

---

## 8. Dual-Mode Acquisition Engine & CUHK Decision Logic

When the user clicks **Download** on a not-yet-downloaded paper in the React UI, `JobManager` executes the following deterministic state machine:

```text
User clicks "Download" on Remote Paper Candidate
                     │
                     ▼
        [1] Check Local PaperRepository
        Already has valid paper.pdf? ──YES──▶ Mark 'skipped_existing', return local PDF ID
                     │ NO
                     ▼
        [2] Enrich OA Availability (if oaPdfUrl missing & DOI present)
        Call lookupUnpaywall(doi)
                     │
                     ▼
        [3] Decide Effective AuthMode (when authPreference === 'auto')
        ┌── oaPdfUrl exists OR isOpenRepositoryHost(canonicalUrl)?
        │     YES ──▶ Effective mode = 'open-access-only' (Zero Login!)
        │             Tier 1 direct HTTP fetch (auto-escalates to Tier 3 open Playwright if blocked)
        │
        └── NO (Paywalled Publisher: Cambridge, Oxford, Elsevier, Wiley, Brill, JSTOR, MUSE...)
              │
              ▼
        Check CUHK Session (cached runAuthCheck, TTL 5 min)
        ┌── ok === true ──▶ Effective mode = 'ezproxy' (or configured shibboleth)
        │                   Run runPaperCrawl() with saved auth/cuhk-state.json
        │                   (If batch > 1 paper: apply computePacedDelayMs(intervalMinutes))
        │
        └── ok === false ──▶ Emit SSE 'job:auth_expired' with actionable reason
                             UI displays non-destructive "CUHK Session Expired" banner
                             + "Check Again & Retry Job" button (never loses queued items)
                     │
                     ▼
        [4] Post-Download Pipeline (automatic inside runPaperCrawl)
        Verify %PDF- magic bytes → Compute SHA-256 → Save data/papers/<year>/<slug>/paper.pdf
        → Extract fulltext.txt via unpdf (flag needsOcr if scanned)
        → Atomically update metadata.json + data/catalog.jsonl
        → Emit SSE 'job:paper_done' → Frontend updates row to [PDF ✓] instantly
```

### Concurrency & Anti-Bot Invariants
- **Strict Global Single-Worker Queue (`concurrency = 1`):** Even if the user clicks "Download" on 5 separate papers rapidly from search results, `JobManager` serializes them into a single FIFO queue so Crawlee/Playwright never spawns competing Chromium profiles or violates per-domain politeness.
- **Automatic Pacing on Multi-Paper Requests:**
  - Single paper click (`targets.length === 1`): starts immediately (respecting existing `DomainRateLimiter` 10s per-domain cooldown).
  - Multi-paper batch (`targets.length > 1`): defaults to paced execution (`1` / `5` / `10` min per paper ±15% jitter) via [`computePacedDelayMs`](../src/crawler/paced-downloader.ts) and displays an upfront ETA in the `AcquireModal` before enqueueing.
- **Zero-Login Resilience:** If CUHK auth is expired or absent, **all Open Access papers remain 100% downloadable**—only paywalled targets pause and prompt for CUHK session refresh.

---

## 9. Storage, Indexing & Performance Strategy

### 9.1 Phase 1 (Zero New Database Dependencies — Instant Consistency with CLI)
- `LibraryService` wraps a singleton [`PaperRepository`](../src/storage/repository.ts) instance in Node.js memory.
- **CLI ↔ Web Synchronization:** Uses `fs.watch(config.catalogPath)` (debounced `300ms`) so if the user runs `pnpm start open ...` or `pnpm start download ...` in a terminal while the web server is running, `LibraryService` automatically reloads `catalog.jsonl` into memory and emits a `library:updated` SSE event to refresh the React UI.
- **Full-Text Search Caching:**
  - Currently `searchLocalLibrary` reads `fulltext.txt` / `fulltext.md` lazily per candidate.
  - For a personal library of `< 1,000` papers, an in-memory normalized text LRU cache (`Map<paperId, { mtimeMs, normPdfText, normMdText }>`, capped at ~150 MB) reduces full-text search latency from ~150ms disk I/O to **< 10ms**.

### 9.2 Phase 2 Scaling Path (Optional — When Library Exceeds ~2,000 Papers)
If the personal library grows to thousands of multi-hundred-page PDFs, add an optional **SQLite FTS5** derived index (`data/library-index.sqlite`, using Node.js 22's built-in `node:sqlite` or `better-sqlite3`):
- `data/catalog.jsonl` + `data/papers/<year>/<slug>/metadata.json` remain the **canonical source of truth** (human-readable, portable, CLI-compatible).
- SQLite FTS5 acts purely as a rebuildable search/facet accelerator (`BM25` ranking, instant `< 5ms` phrase queries and `snippet()` generation across 10,000+ PDFs, `rebuildIndex()` from `catalog.jsonl` on schema change).

### 9.3 Efficient PDF Delivery & Thumbnails
- **Byte-Range Streaming (`HTTP 206`):** `GET /api/papers/:id/pdf` parses the `Range: bytes=start-end` header and streams chunks via `fs.createReadStream(pdfPath, { start, end })`. Large 30 MB scanned archaeology PDFs open page 1 in `< 100ms` without downloading the whole file first.
- **ETag Caching:** Uses the already-computed `artifact.sha256` as a strong `ETag`; browsers return `304 Not Modified` on repeat views.
- **Minimalist Grid View Thumbnails:**
  - *Phase 1:* Clean typographic paper cover cards (journal name header, bold serif/sans title, author, year, discipline color bar, page count)—fast, crisp, zero native image dependencies.
  - *Phase 2 (Optional):* Lazy first-page PDF thumbnail generation cached to `data/papers/<year>/<slug>/thumb.webp` (or client-side `pdfjs-dist` canvas rendering for visible grid cards).

---

## 10. Error Handling & Edge Cases

| Scenario | Backend Behavior | Frontend UX |
| --- | --- | --- |
| OpenAlex returns HTTP `429` / `503` during online search | Existing [`searchOpenAlex`](../src/discovery/openalex.ts) automatically retries & falls back to Crossref; returns `meta.provider: 'crossref_fallback'` and `meta.notices[]`. | Subtle dismissible info pill above results: *"Showing Crossref results (OpenAlex temporarily rate-limited)"*. |
| One open-access source fails (e.g., CORE `429` without key) | [`searchOpenDatabases`](../src/discovery/open-databases.ts) isolates the failure and populates `warnings[]` while returning hits from healthy sources. | Shows partial results normally + compact amber warning badge listing skipped source(s). |
| CUHK session expires mid-batch download | `JobManager` halts remaining paywalled items immediately (`status: 'auth_expired'`), preserves completed PDFs, emits SSE `job:auth_expired`. | Persistent banner with *"CUHK session expired — refresh login (`pnpm run auth:login`) and click Resume"*. |
| Publisher serves HTML paywall disguised as PDF | Existing `verifyPdfBuffer` rejects non-`%PDF-` payload; Crawlee falls back to HTML extraction if full text is present, or marks `paywalled`. | Job item shows `Paywalled` badge with link to open canonical URL directly in browser. |
| Scanned image-only PDF (e.g., older JSTOR scan) | `extractPdfTextFromFile` sets `needsOcr: true` on `ArtifactRecord`. | Details Drawer shows *"Scanned PDF — OCR needed for full-text search"* badge while PDF viewer still renders every page cleanly. |
| Browser closes while paced download runs | `JobManager` runs inside the Node.js server independent of browser tabs; state persists in `data/web-jobs.json`. | Re-opening the web app reconnects SSE and immediately displays current progress & countdown. |
| Invalid or missing Basic Auth credentials | HTTP `401` + `WWW-Authenticate: Basic realm="Human Hub Research Library"`; rate-limited after 10 failures. | Native browser Basic Auth prompt; no sensitive data leaked in error body. |

---

## 11. Implementation Roadmap & Milestones

### Phase 1 — Backend Foundation & Local Library MVP (Google Drive Browser + PDF Viewer)
- [ ] Add `fastify`, `@fastify/static`, `@fastify/helmet`, `@fastify/rate-limit` to root `package.json`; add `dev:web`, `build:web`, `start:web` scripts.
- [ ] Extend `src/config.ts` and `.env.example` with `WEB_HOST`, `WEB_PORT`, `WEB_AUTH_ENABLED`, `WEB_AUTH_USER`, `WEB_AUTH_PASS`.
- [ ] Implement `src/server/middleware/basic-auth.ts` (`timingSafeEqual`) + security headers + path-traversal guard.
- [ ] Implement `LibraryService` (wrapping `PaperRepository` + `fs.watch` + full-text cache) and routes: `/api/library`, `/api/library/search`, `/api/library/summary`, `/api/papers/:id`, `/api/papers/:id/pdf` (with HTTP `206` Range streaming), `/api/papers/:id/text`, `/api/papers/:id/markdown`, `/api/export/bibtex`, `/api/export/csl-json`.
- [ ] Scaffold `web/` with React 19 + TypeScript + Vite + Tailwind CSS + TanStack Query + Lucide icons.
- [ ] Build Google Drive 3-pane UI: `Sidebar` (folder tree + storage stats), `TopSearchBar` (instant local search + filter chips), `PaperListView` & `PaperGridView`, `DetailsDrawer`, and `PdfReaderModal`.

### Phase 2 — Remote Discovery & On-Demand Download (Zero-Login + CUHK)
- [ ] Implement `DiscoveryService` wrapping `searchOpenAlex` (with Crossref fallback), `searchOpenDatabases`, `resolveOpenDoi`, and `lookupUnpaywall`, annotating every result with `localStatus` and `accessStrategy`.
- [ ] Implement `AuthStatusService` wrapping `runAuthCheck` with 5-minute TTL cache and manual refresh endpoint.
- [ ] Implement `JobManager` (FIFO single-worker queue, `AbortController`, `data/web-jobs.json` persistence) and SSE stream (`/api/jobs/stream`).
- [ ] Build `DiscoverPage` (Omnibar `Search Online` + `Unified` view, publisher & open-source filters, citation sort, 1-click `Download (Free OA)` / `Download (CUHK)` buttons) and `ImportDoiModal` (paste DOIs or URLs).
- [ ] Build Drive-style bottom-right `QueuePanel` toast + `/queue` page with live SSE progress and automatic library cache invalidation on completion.

### Phase 3 — Paced Batch Downloads & Curation Polish
- [ ] Add multi-select checkboxes on remote search results + `AcquireModal` allowing `1` / `5` / `10` min anti-bot pacing with live ETA preview (`estimatePacedSchedule`) before starting.
- [ ] Add `PATCH /api/papers/:id` for personal tag/keyword editing and discipline reclassification from the Details Drawer.
- [ ] Add `POST /api/papers/:id/extract` button in Details Drawer to re-run PDF text extraction.
- [ ] Add keyboard navigation (`j`/`k` move selection, `Enter` open PDF, `/` focus search, `i` toggle Details Drawer, `Esc` close modals).

### Phase 4 — Optional Enhancements (Post-MVP)
- [ ] Built-in Node.js `node:sqlite` FTS5 derived full-text index if library exceeds 2,000+ papers.
- [ ] Optional `pdfjs-dist` first-page thumbnail caching (`thumb.webp`) for Grid View.
- [ ] Dark mode toggle (`prefers-color-scheme`) and local reading progress persistence (last opened PDF page per paper).

---

## 12. Verification & Testing Strategy

### 12.1 Automated Backend Tests (`tests/web-server.test.ts` via `node:test` + Fastify `app.inject()`)
- **Basic Auth Security:** Reject missing header (`401` + `WWW-Authenticate`), reject wrong password (`401`), reject malformed Base64 (`401`), accept valid `admin:P@ssW0rd` (`200`), verify rate limiter trips after repeated `401`s.
- **Library & Search API:** Verify `/api/library/search` returns diacritic-insensitive matches and full-text snippets; verify `/api/library/summary` counts match fixture catalog.
- **HTTP Range PDF Streaming & Path Guard:** Verify `GET /api/papers/:id/pdf` returns `200` + `ETag`, handles `Range: bytes=0-1023` with `206 Partial Content`, and returns `404` for unknown IDs or traversal attempts (`../`).
- **Discovery Cross-Referencing:** Mock `searchOpenAlex` / `searchOpenDatabases` and verify local papers are tagged `localStatus: 'downloaded_pdf'`, OA hits are tagged `accessStrategy: 'open_access'`, and paywalled hits reflect CUHK auth state.
- **Job Manager & SSE:** Verify single-concurrency queueing, zero-login OA routing, CUHK session expiry handling (`job:auth_expired`), and immediate abort on `POST /api/jobs/:id/cancel`.

### 12.2 Frontend & End-to-End Verification
- **Type Safety & Build:** `pnpm run build && pnpm run build:web` with zero TypeScript errors.
- **Live Smoke Test:**
  1. Launch `pnpm run start:web` with `WEB_AUTH_USER=admin` and `WEB_AUTH_PASS=P@ssW0rd`.
  2. Authenticate in browser, verify Drive-style list & grid views render local downloaded PDFs, inspect metadata in right drawer, and stream a PDF in the built-in modal.
  3. Search an un-downloaded Open-Access topic (e.g., `"Aristotle phronesis"` in `Open` mode), click **Download (Free OA)**, watch SSE progress complete, and open the newly downloaded PDF immediately without reloading.
  4. Search a paywalled publisher paper with active CUHK auth (`auth:check` = `ok: true`), click **Download (CUHK)**, verify EZproxy acquisition, catalog update, and immediate searchability in `My Library`.


//

### Recommendation: Build **Within This Existing Project** (Same Git Repo)

Keep the web application inside `/Users/momo1971/workspace/human-hub-research-paper` (on a new Git branch like `feat/web-library`) using a clean folder boundary (`src/server/` for the Node.js API + `web/` for the React SPA).

#### Why Same Repo Is Better (Especially When Building with an AI LLM)
1. **Full Context for the AI LLM:** The LLM can read your existing [`PaperRepository`](file:///Users/momo1971/workspace/human-hub-research-paper/src/storage/repository.ts#L28-L199), [`searchLocalLibrary`](file:///Users/momo1971/workspace/human-hub-research-paper/src/storage/search.ts#L179-L385), [`PaperMetadataSchema`](file:///Users/momo1971/workspace/human-hub-research-paper/src/schemas.ts#L41-L65), and [`runPaperCrawl`](file:///Users/momo1971/workspace/human-hub-research-paper/src/crawler/orchestrator.ts#L147-L250) directly in the same workspace. Separate repos cause DTO drift and force the LLM to guess types across repo boundaries.
2. **Direct ESM Imports (Zero Duplication):** Your Node.js web server imports `src/` modules directly—no fragile cross-repo paths, no spawning CLI subprocesses, and instant sharing of `data/catalog.jsonl`, `data/papers/`, `auth/cuhk-state.json`, and `.env`.
3. **One-Command Verification:** After every AI edit, you can validate the entire stack (CLI + Web Server + React build + tests) together, guaranteeing nothing breaks.
4. **Zero Risk to the CLI:** Putting the web code in `src/server/` and `web/` on a feature branch keeps `src/main.ts` completely untouched.

*(A separate repo is only worth it if the frontend and backend use different languages/teams or are deployed independently to a public cloud host like Vercel.)*

---

### Step-by-Step Build Plan (Optimized for AI LLM Development)

Work **one step per AI prompt/session**, always referencing [web_plan.md](file:///Users/momo1971/workspace/human-hub-research-paper/doc/web_plan.md) as the spec and verifying build + tests before moving to the next step.

#### Step 0 — Git Safety & Baseline Check
1. Commit your current working CLI code (or tag it, e.g., `v1.0-cli`).
2. Create an isolated feature branch:
   ```bash
   git checkout -b feat/web-library
   ```
3. Add `/web/dist/` and `/web/node_modules/` to `.gitignore`.
4. Confirm baseline passes: `pnpm run build && pnpm test`.

#### Step 1 — Node.js Web Server Skeleton & Basic Auth (`src/server/`)
- **What to ask the LLM:** Implement Section 5 & Section 3 backend skeleton from [web_plan.md](file:///Users/momo1971/workspace/human-hub-research-paper/doc/web_plan.md):
  - Install `fastify`, `@fastify/static`, `@fastify/helmet`, `@fastify/rate-limit`.
  - Add `WEB_HOST`, `WEB_PORT`, `WEB_AUTH_ENABLED`, `WEB_AUTH_USER`, `WEB_AUTH_PASS` to [config.ts](file:///Users/momo1971/workspace/human-hub-research-paper/src/config.ts) and `.env`.
  - Build `src/server/middleware/basic-auth.ts` (`timingSafeEqual` + IP brute-force rate limit) and `GET /api/system/health`.
  - Add `pnpm run dev:web` script.
- **Verify:** `curl` without auth returns `401` + `WWW-Authenticate`; `curl -u admin:P@ssW0rd` returns `200`; unit tests pass.

#### Step 2 — Local Library API & HTTP Range PDF Streaming
- **What to ask the LLM:** Implement Sections 7.1, 7.2, and 9.1:
  - `src/server/services/library-service.ts` wrapping [`PaperRepository`](file:///Users/momo1971/workspace/human-hub-research-paper/src/storage/repository.ts#L28-L199) + `fs.watch` auto-reload + in-memory normalized full-text cache.
  - Endpoints: `GET /api/library`, `GET /api/library/search`, `GET /api/library/summary`, `GET /api/papers/:id`, `GET /api/papers/:id/pdf` (with `206 Partial Content` byte-range streaming, `ETag`, and strict path-traversal guard), `/text`, `/markdown`, `/api/export/bibtex`, `/api/export/csl-json`.
- **Verify:** Fastify `app.inject()` tests in `tests/web-server.test.ts` pass for search, range requests, and path traversal rejection.

#### Step 3 — Minimalistic Google Drive React UI (MVP: Browse, Search & Read Local PDFs)
- **What to ask the LLM:** Implement Section 6 (`web/` React 19 + Vite + TypeScript + Tailwind + TanStack Query):
  - Configure Vite `/api` proxy to `http://127.0.0.1:3001`.
  - Build the 3-pane Google Drive shell:
    - **Left Sidebar:** `My Library`, discipline folder tree (`History`, `Archaeology`, `Philosophy`, `Humanities`), storage stats, BibTeX export button.
    - **Top Omnibar:** Instant debounced local search + filter popover (year, discipline, PDF/HTML format) + List/Grid view toggle.
    - **Main Canvas:** Dense Drive-style `PaperListView` & clean `PaperGridView`.
    - **Right Details Drawer:** Metadata, abstract, matched full-text snippets, BibTeX copy, `needsOcr` badge.
    - **PDF Reader Modal:** Full-screen inline `<iframe src="/api/papers/:id/pdf">` + extracted text / Markdown tab.
- **Verify:** Run `pnpm run dev:web`, log in with `admin:P@ssW0rd`, browse downloaded PDFs, test full-text search snippets, and open a PDF in the modal.

#### Step 4 — Remote Discovery API & Dual-Mode Download Queue (Zero-Login + CUHK)
- **What to ask the LLM:** Implement Sections 7.3, 7.4, 7.5, and 8:
  - `DiscoveryService` wrapping [`searchOpenAlex`](file:///Users/momo1971/workspace/human-hub-research-paper/src/discovery/openalex.ts) (with automatic Crossref fallback) and [`searchOpenDatabases`](file:///Users/momo1971/workspace/human-hub-research-paper/src/discovery/open-databases.ts), cross-referencing every hit against `LibraryService` (`localStatus` + `accessStrategy`).
  - `AuthStatusService` wrapping [`runAuthCheck`](file:///Users/momo1971/workspace/human-hub-research-paper/src/auth/bootstrap.ts) with 5-minute TTL cache (`GET /api/system/auth-status`).
  - `JobManager` (single-worker FIFO queue, `AbortController`, `data/web-jobs.json`, auto-routing OA → `open-access-only` and paywalled → `ezproxy`, `1`/`5`/`10` min anti-bot pacing for batches) + SSE stream (`GET /api/jobs/stream`).
- **Verify:** Automated tests covering OA routing, CUHK expiry handling (`job:auth_expired`), and job cancellation.

#### Step 5 — Online Discovery UI, 1-Click Downloads & Live SSE Queue
- **What to ask the LLM:** Connect the React UI to Step 4:
  - Add `Local` / `Online` / `Both` scope switcher in the Top Omnibar + publisher/open-database filter popover + `Sort: Top Cited`.
  - Add smart action buttons on remote rows: **`Open PDF`** (already downloaded), **`Download (Free OA)`** (zero login), **`Download (CUHK)`** (EZproxy), or **`CUHK Login Required`** warning modal.
  - Add `+ Import DOI / URL` dialog, multi-select batch **`AcquireModal`** (`1` / `5` / `10` min pacing + ETA), and bottom-right Drive-style live SSE `QueuePanel` toast.
  - Auto-invalidate TanStack Query `['library']` & `['discover']` caches on `job:paper_done` so downloaded papers appear immediately.
- **Verify:** Live-test downloading one zero-login OA paper and one CUHK-proxied paper end-to-end from the browser UI.

#### Step 6 — Single-Port Production Packaging & Final Hardening
- **What to ask the LLM:**
  - Wire `@fastify/static` in `src/server/index.ts` to serve `web/dist/` with SPA fallback behind Basic Auth.
  - Add `pnpm run build:web` and `pnpm run start:web` scripts so one command launches the full app on `http://127.0.0.1:3000`.
  - *(Optional)* If accessing from another device (iPad/phone), put it behind HTTPS via `tailscale serve` or Caddy.
- **Verify:** `pnpm run build && pnpm run build:web && pnpm test` passes 100%; production `pnpm run start:web` works end-to-end.

---

### Tips for Smooth AI LLM Execution
- **Anchor every prompt to the spec:** Start each prompt with *"Implement Step N following `doc/web_plan.md`. Do not modify existing CLI behavior in `src/main.ts`."*
- **Keep steps atomic:** Don't ask the LLM to build Steps 1–5 in one giant prompt; finishing and testing the backend API (Steps 1–2) before scaffolding React (Step 3) eliminates 90% of integration bugs.
- **Gate every step on tests:** Require `pnpm run build && pnpm test` (and `pnpm run build:web` from Step 3 onward) to pass before moving to the next step.

Whenever you're ready, say **"start Step 1"** and we can build it step by step right here.
