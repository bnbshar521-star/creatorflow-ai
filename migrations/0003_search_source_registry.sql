-- Controlled source registry and scheduled ingestion history.
CREATE TABLE IF NOT EXISTS search_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  feed_url TEXT NOT NULL UNIQUE,
  allowed_domains TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  last_fetched_at TEXT,
  last_success_at TEXT,
  last_error TEXT,
  last_indexed_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_search_sources_enabled_fetch
  ON search_sources(enabled, last_fetched_at);

CREATE TABLE IF NOT EXISTS search_ingestion_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scheduled_at TEXT NOT NULL,
  sources_checked INTEGER NOT NULL DEFAULT 0,
  documents_indexed INTEGER NOT NULL DEFAULT 0,
  summary_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_search_ingestion_runs_created
  ON search_ingestion_runs(created_at);
