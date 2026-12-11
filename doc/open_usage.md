Added the **`pnpm start open`** command so users **without a CUHK account** can search and download legal open-access research papers immediately—with zero login, cookies, or university proxy required.

### What Was Implemented

1. **Multi-Database Open-Access Discovery Client** — [open-databases.ts](file:///Users//workspace/human-hub-research-paper/src/discovery/open-databases.ts)
   - [`searchDoaj`](file:///Users//workspace/human-hub-research-paper/src/discovery/open-databases.ts#L275-L371) — Native keyless **DOAJ** JSON API client (extracts `bibjson`, DOIs, and direct PDF links).
   - [`searchZenodo`](file:///Users//workspace/human-hub-research-paper/src/discovery/open-databases.ts#L428-L514) — Native keyless **Zenodo** REST API client (extracts direct `.pdf` file URLs from `files[].links.self`).
   - [`searchCore`](file:///Users//workspace/human-hub-research-paper/src/discovery/open-databases.ts#L548-L637) — **CORE v3** API client with optional free `CORE_API_KEY` ([config.ts](file:///Users//workspace/human-hub-research-paper/src/config.ts), [.env.example](file:///Users//workspace/human-hub-research-paper/.env.example)) and graceful 429 warning isolation.
   - [`OPEN_DATABASE_PRESETS`](file:///Users//workspace/human-hub-research-paper/src/discovery/open-databases.ts#L32-L165) — Curated Cloudflare-free OpenAlex open-access sources covering all legal databases in [openDatabase.md](file:///Users//workspace/human-hub-research-paper/doc/openDatabase.md):
     - **General:** `openalex-oa`, `doaj`, `zenodo`, `core`, `scienceopen`
     - **Philosophy:** `philpapers` (alias `philarchive`), `philsci` (PhilSci-Archive), `ergo`, `phimp` (Philosophers' Imprint)
     - **Humanities & History:** `olh` (Open Library of Humanities), `johd` (Journal of Open Humanities Data), `rdjhss` (Research Data Journal for the Humanities & Social Sciences)
     - **Archaeology:** `joad` (Journal of Open Archaeology Data), `ads` (ADS Library — Archaeology Data Service)
   - [`searchOpenDatabases`](file:///Users//workspace/human-hub-research-paper/src/discovery/open-databases.ts#L713-L827) — Queries sources in parallel (with smart discipline defaults via [`getDefaultOpenSourcesForDiscipline`](file:///Users//workspace/human-hub-research-paper/src/discovery/open-databases.ts#L167-L178)), deduplicates overlapping DOIs, enriches missing PDF links via **Unpaywall**, isolates per-source errors into `warnings`, and prioritizes direct OA PDFs first.
2. **Zero-Login CLI Command (`pnpm start open`)** — [`handleOpen`](file:///Users//workspace/human-hub-research-paper/src/main.ts#L152-L390) in [main.ts](file:///Users//workspace/human-hub-research-paper/src/main.ts)
   - Always enforces `authMode: 'open-access-only'` regardless of `.env` or `auth/cuhk-state.json`.
   - Supports `--query`, `--keywords`, `--sources` (`all` or comma-separated IDs), `--discipline`, `--dois`, `--urls` (e.g., JSTOR Open/Free Content or Zenodo URLs), `--year-from`, `--year-to`, `--limit`, optional pacing (`--interval <min>`), `--discover-only`, `--dry-run`, and `--list-sources`.
3. **Open-Repository Proxy Exclusion & Docs**
   - Expanded [`NON_PROXIED_OPEN_HOSTS`](file:///Users//workspace/human-hub-research-paper/src/auth/proxy-url.ts#L34-L57) in [proxy-url.ts](file:///Users//workspace/human-hub-research-paper/src/auth/proxy-url.ts) so open repositories are never wrapped in CUHK EZproxy.
   - Updated [README.md](file:///Users//workspace/human-hub-research-paper/README.md) and [CONTEXT.md](file:///Users//workspace/human-hub-research-paper/CONTEXT.md) with zero-login quick start, source table, and examples.

> **Compliance note:** All legal open-access repositories and journals from [openDatabase.md](file:///Users//workspace/human-hub-research-paper/doc/openDatabase.md) are supported. **Sci-Hub** was intentionally excluded to keep the tool strictly compliant with copyright law and legal open-access / authorized institutional access.

---

### How to Use (No CUHK Account Needed)

```bash
# List all supported free open-access databases and discipline defaults
pnpm start open --list-sources

# Preview matching open-access papers without downloading (--dry-run)
pnpm start open --query "Aristotle phronesis" --discipline philosophy --sources doaj,zenodo,philpapers,ergo --limit 4 --dry-run

# Search & download legal OA PDFs immediately (zero login!)
pnpm start open --query "Aristotle phronesis" --discipline philosophy --limit 5
pnpm start open --query "Late Bronze Age" --discipline archaeology --sources zenodo,doaj,joad,ads --limit 5
pnpm start open --query "early modern trade" --discipline history --sources olh,johd,rdjhss,doaj,zenodo --limit 5

# Direct legal OA downloads by DOI (via Crossref + Unpaywall) or OA URL (e.g., JSTOR Open)
pnpm start open --dois "10.3998/ergo.7956,10.5281/zenodo.22640920"
pnpm start open --urls "https://www.jstor.org/stable/<open-access-id>"
```

---

### Verification

- **Build & Unit Tests:** `pnpm run build && pnpm test` — **0 TypeScript errors**, **30/30 tests passing** (including 6 new offline tests in [open-databases.test.ts](file:///Users//workspace/human-hub-research-paper/tests/open-databases.test.ts)).
- **Live Zero-Auth Smoke Test:**
  - `pnpm start open --list-sources` & `--dry-run` (`doaj,zenodo,philpapers,ergo`) returned verified direct OA PDF targets from Zenodo, DOAJ, and Ergo while isolating transient per-source errors cleanly.
  - `AUTH_STATE_PATH=/tmp/nonexistent-cuhk-state.json pnpm start open --query "Aristotle phronesis" --discipline philosophy --sources zenodo --limit 1` downloaded and verified a real `%PDF-` paper in `3.5s` (`pdfsDownloaded: 1, errors: 0, authExpired: false`) without any CUHK session file.
