# Search scaling foundation: 100,000 concurrent users

## Implemented layers
- Cloudflare edge cache stores publisher-verified non-news results for 180 seconds.
- Identical in-flight searches from the same authenticated session are coalesced within one Worker isolate.
- A provider gateway bounds upstream fan-out to two active provider tasks per isolate.
- Provider circuit breakers open after three consecutive failures and cool down for 30 seconds before retrying.
- The public SearXNG health registry is cached in isolate memory for 10 minutes; only a small number of instances are queried per request.
- Publisher RSS checks and HTML-search fallbacks also use the bounded provider pool.
- Current-news requests remain live and continue to require publisher-page content and publication-date verification.

## Critical distinction
The provider gateway and circuit breakers are per-isolate, not a globally coordinated quota. Cloudflare can run many isolates/locations, so total upstream concurrency can still multiply with traffic. This implementation improves burst behavior and avoids repeatedly hitting known-bad providers, but it does not yet provide a distributed global provider quota, nor prove 100,000 concurrent searches.

## Remaining production work
1. Deploy a dedicated shared Search Gateway with provider-specific global concurrency/rate limits, bounded queues, circuit breakers, and provider contracts/quotas. Public SearXNG instances must remain best-effort fallback, not assumed capacity.
2. Add Cloudflare WAF/rate limiting and abuse protection to /api/research.
3. Use Queues for background indexing/refresh and avoid running crawl/index work in the synchronous user-search path.
4. Add provider and request telemetry: request rate, cache hit ratio, provider 429/5xx, open-circuit counts, verification success, p50/p95/p99 latency, and cost.
5. Load-test in stages at 1k, 10k, then 100k concurrent clients, with both repeated and unique queries. Do not advertise readiness until the tests pass.

## Capacity math
Concurrency is not request rate. 100,000 users each searching once over 60 seconds is about 1,667 incoming searches/second. If all search within one second, it is 100,000 searches/second. Unique fresh searches cannot be made unlimited by open-source software; upstream provider quotas and compute capacity remain hard constraints.

## Rollout
The bounded provider gateway is isolated on branch feat/distributed-search-gateway. It has not been merged or deployed. CI and production smoke tests must pass before rollout. No 100k-capacity or 2–7 second SLA is claimed.