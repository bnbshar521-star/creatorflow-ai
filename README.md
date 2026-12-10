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
- Public-web HTML fallback now tries Google Web first, then Bing, Brave, and Mojeek. Google HTML parsing is best-effort because Google may serve consent/challenge pages or change markup; results are not trusted until the publisher page is fetched and verified. Google HTML access is not an official API, has no guaranteed quota or uptime, and must not be advertised as unlimited.
- Search discovery and publisher verification run with bounded timeouts and parallel fallbacks. The 2–7 second response target is an optimization goal, not a guarantee; slow or blocked sources can exceed it. Current-news requests still require recent, dated publisher evidence and never use stale cache as proof.
- Search excerpts are untrusted evidence. The assistant should cite only claims supported by returned sources.


## Search scaling status
See [docs/SEARCH-SCALING-100K.md](docs/SEARCH-SCALING-100K.md) for the initial edge-cache and request-coalescing layer and the remaining 100k-concurrency requirements. This is not a load-test result or an unlimited-capacity guarantee.


## Search gateway status
The current research route has bounded provider fan-out and per-isolate circuit breakers. This is a protective first layer, not a shared global provider quota or a 100,000-concurrent-search certification. See `docs/SEARCH-SCALING-100K.md` for remaining distributed gateway, queue, rate-limit, and load-test work.


## GitHub project repository setup
See [docs/GITHUB-PROJECT-REPOSITORY-SETUP.md](docs/GITHUB-PROJECT-REPOSITORY-SETUP.md) for the secure setup of a dedicated private repository and a narrowly scoped token. These settings are prerequisites only; they do not enable project saving or deployment until the corresponding backend integration is implemented and tested.


## Platform expansion and buyer readiness
See [docs/PLATFORM-EXPANSION-PLAN.md](docs/PLATFORM-EXPANSION-PLAN.md) for the phased delivery plan, capability acceptance criteria, security requirements, and buyer handoff gates.

## Pre-release and buyer acceptance tests
See [docs/PRE-RELEASE-TEST-PLAN.md](docs/PRE-RELEASE-TEST-PLAN.md) for the manual acceptance matrix covering deployment, authentication, tenant isolation, Arabic/English Builder workflows, security checks, open-source inference, files/media, project persistence, publishing, and buyer transfer. Untested or unconfigured capabilities must remain explicitly marked as such.

## Open-source AI buyer handoff
See [open-source/BUYER-HANDOFF.md](open-source/BUYER-HANDOFF.md) for buyer-owned Ollama setup, secure endpoint requirements, Cloudflare configuration, strict no-managed-fallback verification, and handover responsibilities.


## Sale readiness and buyer due diligence
See [docs/SALE-READINESS.md](docs/SALE-READINESS.md) for the current project scope, known limitations, seller acceptance checklist, and secure buyer handover requirements.
