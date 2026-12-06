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

## Product priorities (approved 2026-12-06)
The customer experience stays centered on one conversational interface. CreatorFlow's own orchestration, planning, and specialist-agent logic should be developed in this repository, using open-source models and self-hostable components where practical. Infrastructure/model hosting is separate from the agent logic; no paid provider or metered service may be activated without explicit owner approval.

Implementation order:
1. **General intelligence and reliability:** improve intent understanding, planning, context handling, tool selection, evidence-grounded research, error recovery, and transparent task status.
2. **Website builder (highest product capability priority):** generate complete project structures and files, validate them, run available checks, fix failures, and provide usable artifacts rather than disconnected snippets.
3. **Software and app builder:** create complete runnable applications, include setup instructions and tests, validate outputs, and iterate on errors.
4. **Image generation:** retain as a secondary feature with explicit, configurable usage limits and safe failure behavior when its self-hosted runtime is unavailable.
5. **Video generation:** defer until the core assistant, website builder, and app/software builder are reliable. Do not present the current browser-based renderer as generative video.

These priorities describe the roadmap, not a claim that every capability is already implemented or deployed. Each capability must be verified with end-to-end tests before being described as production-ready.
