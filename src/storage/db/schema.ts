/**
 * Embedded SQLite / Cloudflare D1 DDL for schema v1.
 * Kept in sync with `src/storage/db/migrations/001_init.sql` so compiled `dist/`
 * bundles require no extra runtime asset copying.
 */
export const SCHEMA_V1_SQL = `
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
  referenced_dois   TEXT NOT NULL DEFAULT '[]',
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
  file_path           TEXT NOT NULL,
  sha256              TEXT NOT NULL,
  byte_size           INTEGER NOT NULL,
  page_count          INTEGER,
  needs_ocr           INTEGER NOT NULL DEFAULT 0,
  extracted_text_path TEXT,
  markdown_path       TEXT,
  downloaded_at       TEXT NOT NULL,
  auth_mode_used      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_papers_discipline_year ON papers(discipline, year DESC);
CREATE INDEX IF NOT EXISTS idx_papers_publisher_norm  ON papers(publisher_norm);
CREATE INDEX IF NOT EXISTS idx_papers_year            ON papers(year DESC);
CREATE INDEX IF NOT EXISTS idx_papers_citations       ON papers(citation_count DESC);
CREATE INDEX IF NOT EXISTS idx_papers_local_status    ON papers(local_status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_authors_name_norm      ON paper_authors(name_norm);
CREATE INDEX IF NOT EXISTS idx_keywords_norm          ON paper_keywords(keyword_norm);
CREATE INDEX IF NOT EXISTS idx_artifacts_paper_id     ON artifacts(paper_id);
CREATE INDEX IF NOT EXISTS idx_artifacts_sha256       ON artifacts(sha256);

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
`;

export function normalizeFold(value: string | undefined | null): string {
    if (!value) return '';
    return value
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}
