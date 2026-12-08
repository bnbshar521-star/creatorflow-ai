# Search scaling foundation: 100,000 concurrent users

## Implemented in this branch
- Cloudflare edge Cache API stores verified non-news search responses for 180 seconds.
- Cache reads reject empty payloads, non-HTTPS URLs, or results without the publisher-verification marker.
- Current-news requests bypass edge and D1 result caches and continue to require live discovery plus publisher-page content/date verification.
- Identical in-flight requests from the same authenticated session are coalesced inside a single Worker isolate. This reduces duplicate provider calls during short bursts.
- The existing Google-only authentication and source-verification requirements remain in place.

## Important limits
This is a first scaling layer, not proof of 100,000 simultaneous fresh searches, 100,000 requests/second, or a 2–7 second SLA. In-flight coalescing is isolate-local. Cloudflare edge cache is not a global distributed lock. Unique cold queries still consume upstream search and publisher capacity.

## Production stages still required
1. Configure Cloudflare WAF/rate limiting for the research endpoint, with abuse controls and explicit capacity monitoring.
2. Deploy a managed SearXNG pool with Valkey-backed limiter and multiple replicas, or obtain provider capacity commitments. Public community instances are best-effort fallback only.
3. Add a Search Gateway with per-provider concurrency caps, circuit breakers, deadlines, retry budgets, and provider-level metrics.
4. Use Queues for background indexing/refresh. Use Durable Objects only for narrowly scoped coordination; do not route all search traffic through one hot object.
5. Load-test in stages at 1k, 10k, and 100k concurrent clients. Measure requests/second, cache hit ratio, p50/p95/p99 latency, provider 429/5xx rates, verification success, and cost.

## Capacity math
Concurrency is not request rate. 100,000 users each searching once over 60 seconds is about 1,667 incoming searches/second. If all search within one second, it is 100,000 searches/second. Open-source software cannot make unique fresh searches unlimited; upstream quotas and compute capacity remain hard constraints.

## Rollout
This implementation is isolated on branch `feat/search-scale-foundation`. It is not deployed to production until merged and deployed. Do not advertise 100k readiness until the required load tests pass.