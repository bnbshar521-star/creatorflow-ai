# CreatorFlow AI

## CreatorFlow Search Engine
- CreatorFlow now has its own full-text search index backed by Cloudflare D1 and SQLite FTS5. The Pages Functions binding is `SEARCH_DB`.
- `/api/research` searches the owned index first and returns source URLs and excerpts for the chat assistant. Normal search requests have no application-level daily or per-user counter.
- `/api/search-index` accepts one public HTTPS HTML page per authenticated Google user and adds it to the index. The indexer checks the site's `robots.txt`, refuses redirects and non-HTML content, limits page size, and stores extracted text only.
- The index is currently empty when first provisioned. It must be populated with permitted pages before broad searches can return results. This first version is a private, growing index—not a complete copy of the public internet.
- Search can be offered without a fixed customer-facing daily quota, but infrastructure still has finite capacity and may incur Cloudflare usage costs. Do not advertise literally infinite capacity or promise zero-cost operation.
- Admin-only sitemap ingestion is available at `/api/search-crawl` and accepts `{ "sitemapUrl": "https://example.com/sitemap.xml" }`. It processes at most 10 same-origin HTTPS pages per run, checks `robots.txt`, skips redirects and non-HTML pages, and requires the encrypted Pages environment variable `SEARCH_CRAWL_ADMIN_EMAILS` (comma-separated Google sign-in email allowlist). Without that setting, sitemap crawling remains disabled.
- Future crawler work: scheduled refresh queues, nested sitemap indexes, duplicate canonicalization, language-aware ranking, abuse controls, and monitoring.
- Optional external fallbacks remain supported only when the owned D1 index is not bound: Tavily, Google Programmable Search, or self-hosted SearXNG. Keep all provider secrets server-side.
- Search excerpts are untrusted evidence. The assistant should cite only claims supported by returned sources.
