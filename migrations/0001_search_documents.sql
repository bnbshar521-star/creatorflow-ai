-- CreatorFlow Search: persistent document store and full-text index.
-- Apply with: npx wrangler d1 migrations apply creatorflow-search --remote
-- Keep this schema aligned with search-index.js and search-crawl.js.

CREATE TABLE IF NOT EXISTS search_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  domain TEXT NOT NULL DEFAULT '',
  published_at TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  content_hash TEXT NOT NULL DEFAULT ''
);

CREATE VIRTUAL TABLE IF NOT EXISTS search_documents_fts
USING fts5(title, content, url UNINDEXED, content='search_documents', content_rowid='id');

CREATE TRIGGER IF NOT EXISTS search_documents_ai
AFTER INSERT ON search_documents BEGIN
  INSERT INTO search_documents_fts(rowid, title, content, url)
  VALUES (new.id, new.title, new.content, new.url);
END;

CREATE TRIGGER IF NOT EXISTS search_documents_ad
AFTER DELETE ON search_documents BEGIN
  INSERT INTO search_documents_fts(search_documents_fts, rowid, title, content, url)
  VALUES ('delete', old.id, old.title, old.content, old.url);
END;

CREATE TRIGGER IF NOT EXISTS search_documents_au
AFTER UPDATE ON search_documents BEGIN
  INSERT INTO search_documents_fts(search_documents_fts, rowid, title, content, url)
  VALUES ('delete', old.id, old.title, old.content, old.url);
  INSERT INTO search_documents_fts(rowid, title, content, url)
  VALUES (new.id, new.title, new.content, new.url);
END;
