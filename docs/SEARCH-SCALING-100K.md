# Search scaling: shared provider quota gateway

## Deployed shared gateway
- A separate Cloudflare Worker named `creatorflow-search-gateway` owns a sharded Durable Object namespace.
- The gateway uses 16 independently named Durable Object shards per provider, avoiding one global hot object.
- Each shard allows up to 4 active leases and 20 lease reservations per second. The nominal per-provider ceiling is therefore 64 concurrent leases and 320 reservations/second across the 16 shards.
- The gateway probes up to 4 shards per lease request. When capacity is full it rejects reservations instead of silently adding unbounded upstream load.
- Leases expire after 15 seconds by default and are explicitly released after the provider request; expiry is a recovery safety net.
- Provider requests through Pages Functions use a service binding to this shared gateway. The existing per-isolate limiter and circuit breaker remain as a second protective layer.

## Important limitations
- The 64 concurrent / 320 reservations-per-second figures are configured admission ceilings per provider, not tested throughput or a guarantee that upstream sources accept that rate.
- Random shard probing can temporarily reject when selected shards are full even if another shard has spare capacity; this trades some utilization for bounded coordination overhead.
- Public SearXNG instances are community-operated and cannot be treated as guaranteed capacity. Provider terms, rate limits, and reliability still apply.
- This is not proof of 100,000 concurrent unique searches. The system will shed excess provider work rather than overwhelm upstreams.

## Validation still required
1. Verify the Pages production deployment has the `SEARCH_GATEWAY` service binding and `/api/health` reports `shared_global_rate_limit: true`.
2. Run lease/release integration tests against the deployed gateway, including concurrent reservations and expiry recovery.
3. Load-test repeated and unique queries at 1k, 10k, and 100k clients. Measure 429 admission rate, p50/p95/p99 latency, provider 429/5xx, cache hits, and cost.
4. Tune per-provider limits only against provider terms and measured capacity.

## Capacity math
100,000 simultaneous users does not mean 100,000 external searches per second unless they all search in the same second. At 100k unique cold searches/second, this gateway will deliberately cap provider admission and return capacity pressure; it is not an unlimited search engine.

## Scheduled search indexing protection
- The six-hour indexer now uses the same shared Durable Object quota gateway for RSS feeds, publisher robots.txt checks, and article fetches.
- Publisher fetches are keyed by normalized host, so the crawler and live research path share the same provider admission ceiling for that host.
- Indexing uses bounded fan-out: at most 3 source jobs at once and at most 2 article fetches per source. The existing per-run cap remains 5 sources / 15 articles.
- The indexer fails closed when the shared gateway is missing or rejects capacity; it does not silently bypass the quota and hammer publishers.
- Lease release runs in `finally`; the gateway's 15-second expiry remains the recovery path if release cannot complete.
- This protects scheduled ingestion from competing without limits against live user searches. It does not add queue-based indexing or establish 100k load capacity.
