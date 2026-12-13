Version 2 of the **Human Hub Research Paper Web Application** (per [web2_plan.md](file:///Users//workspace/human-hub-research-paper/doc/web2_plan.md)) is fully implemented and verified.

### Summary of What Was Built

1. **UI Dark Mode Toggle (`Light` / `Dark` / `System`, Zero-FOUC)**
   - Configured Tailwind CSS v4 class-based dark mode (`@custom-variant dark`) in [globals.css](file:///Users//workspace/human-hub-research-paper/web/src/styles/globals.css) and CSP-safe blocking initialization via [theme-init.js](file:///Users//workspace/human-hub-research-paper/web/public/theme-init.js) loaded in [index.html](file:///Users//workspace/human-hub-research-paper/web/index.html).
   - Added [`useTheme`](file:///Users//workspace/human-hub-research-paper/web/src/hooks/useTheme.ts) (`Shift+D` shortcut + toolbar toggle button in [TopSearchBar.tsx](file:///Users//workspace/human-hub-research-paper/web/src/components/TopSearchBar.tsx)), full dark-mode palettes across all views/modals, and an **Invert PDF** night-reading toggle inside [PdfReaderModal.tsx](file:///Users//workspace/human-hub-research-paper/web/src/components/PdfReaderModal.tsx).

2. **Keyword-Less Multi-Facet Search (Local Library + Online Databases)**
   - Updated [`SearchQuerySchema`](file:///Users//workspace/human-hub-research-paper/src/schemas.ts) with optional `author` and empty `terms`.
   - Enabled keyword-less facet discovery (`disciplines`, `publishers`, `sources`, `author`, `yearFrom`, `yearTo`, `oaOnly`) across [openalex.ts](file:///Users//workspace/human-hub-research-paper/src/discovery/openalex.ts) (including author-ID lookup + citation sorting fallback), [crossref.ts](file:///Users//workspace/human-hub-research-paper/src/discovery/crossref.ts), [open-databases.ts](file:///Users//workspace/human-hub-research-paper/src/discovery/open-databases.ts), [discovery-service.ts](file:///Users//workspace/human-hub-research-paper/src/server/services/discovery-service.ts), and [discover.ts](file:///Users//workspace/human-hub-research-paper/src/server/routes/discover.ts).
   - Added Author, Local Publisher, and `My Uploads` filters plus a removable **Active Filter Chips Bar** in [TopSearchBar.tsx](file:///Users//workspace/human-hub-research-paper/web/src/components/TopSearchBar.tsx) and wired keyword-less online/unified search in [App.tsx](file:///Users//workspace/human-hub-research-paper/web/src/App.tsx).

3. **SQLite + FTS5 Metadata Database & Pluggable Storage Drivers**
   - Built [`SqliteMetadataStore`](file:///Users//workspace/human-hub-research-paper/src/storage/db/sqlite-store.ts) on Node 22's built-in `node:sqlite` (`WAL` mode, normalized `papers` / `paper_authors` / `paper_keywords` / `artifacts`, FTS5 `unicode61 remove_diacritics 2`, weighted BM25 ranking, snippets, SHA-256 & DOI duplicate lookups, and automatic sync from `data/catalog.jsonl`).
   - Added [`CloudflareD1Client`](file:///Users//workspace/human-hub-research-paper/src/storage/db/d1-client.ts) and [`ObjectStorage`](file:///Users//workspace/human-hub-research-paper/src/storage/object-store/types.ts) with [`LocalObjectStorage`](file:///Users//workspace/human-hub-research-paper/src/storage/object-store/local-store.ts) and [`R2ObjectStorage`](file:///Users//workspace/human-hub-research-paper/src/storage/object-store/r2-store.ts), wired into [library-service.ts](file:///Users//workspace/human-hub-research-paper/src/server/services/library-service.ts) and Range-enabled [files.ts](file:///Users//workspace/human-hub-research-paper/src/server/routes/files.ts).

4. **User PDF Upload + Metadata Input**
   - Added multipart endpoints `POST /api/papers/upload/inspect` (validates `%PDF-` magic bytes, computes SHA-256 duplicate check, extracts page count/text via `unpdf`, auto-detects DOI & prefills metadata) and `POST /api/papers/upload` (validates metadata, rejects `409 Conflict` duplicates unless confirmed, stores via `ObjectStorage`, and indexes immediately into SQLite/FTS5) in [upload.ts](file:///Users//workspace/human-hub-research-paper/src/server/routes/upload.ts).
   - Created [UploadPaperModal.tsx](file:///Users//workspace/human-hub-research-paper/web/src/components/UploadPaperModal.tsx) with drag-and-drop, inline DOI lookup, duplicate warning + `Open Existing`, global window PDF drop overlay in [App.tsx](file:///Users//workspace/human-hub-research-paper/web/src/App.tsx), **Upload PDF** & **My Uploads** sidebar actions in [Sidebar.tsx](file:///Users//workspace/human-hub-research-paper/web/src/components/Sidebar.tsx), and `Uploaded` badges in [StatusBadge.tsx](file:///Users//workspace/human-hub-research-paper/web/src/components/StatusBadge.tsx).

5. **Docker & Cloudflare Deployment Ready**
   - Added unauthenticated liveness probe `GET /api/health` in [system.ts](file:///Users//workspace/human-hub-research-paper/src/server/routes/system.ts) (`publicPaths` in [basic-auth.ts](file:///Users//workspace/human-hub-research-paper/src/server/middleware/basic-auth.ts)).
   - Created multi-stage [Dockerfile](file:///Users//workspace/human-hub-research-paper/Dockerfile) (`runtime-lite` default + `runtime-full` with Playwright Chromium), [.dockerignore](file:///Users//workspace/human-hub-research-paper/.dockerignore), [docker-compose.yml](file:///Users//workspace/human-hub-research-paper/docker-compose.yml) (with optional `cloudflared` tunnel sidecar), [wrangler.jsonc](file:///Users//workspace/human-hub-research-paper/wrangler.jsonc), [worker.ts](file:///Users//workspace/human-hub-research-paper/cloudflare/worker.ts), and updated [.env.example](file:///Users//workspace/human-hub-research-paper/.env.example).

---

### Verification
- `pnpm run build && pnpm run build:web && pnpm test`: **0 TypeScript/Vite errors**, **39/39 tests passing** (including new [v2-features.test.ts](file:///Users//workspace/human-hub-research-paper/tests/v2-features.test.ts)).
- **Live production smoke test** (`node dist/server/index.js`):
  - `GET /api/health` → `200 {"ok":true,"db":"sqlite","storage":"local"}` (no auth required)
  - `GET /` → `401` unauthenticated; `200` with `admin:P@ssW0rd` serving `theme-init.js`
  - `GET /api/library?discipline=philosophy` → `200` returning auto-migrated library records

### Quick Commands
```bash
# Local production run
pnpm run build && pnpm run build:web && pnpm run start:web

# Docker (lite image for Cloudflare / Open-Access + Uploads)
docker compose up --build -d

# Docker with Cloudflare Tunnel sidecar (set CLOUDFLARE_TUNNEL_TOKEN in .env)
docker compose --profile tunnel up --build -d

# Docker with Playwright Chromium for CUHK EZproxy
DOCKER_TARGET=runtime-full docker compose up --build -d
```
