import { DurableObject } from "cloudflare:workers";

const SHARD_COUNT = 16;
const MAX_CONCURRENT_PER_SHARD = 4;
const MAX_REQUESTS_PER_SECOND_PER_SHARD = 20;
const DEFAULT_LEASE_MS = 15000;

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" }
  });
}

function validProvider(value) {
  return typeof value === "string" && /^[a-zA-Z0-9._:-]{1,80}$/.test(value);
}

export class SearchQuotaShard extends DurableObject {
  async fetch(request) {
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    let body;
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
    const action = body?.action;
    if (action === "acquire") {
      const leaseId = crypto.randomUUID();
      const now = Date.now();
      const ttlMs = Math.max(1000, Math.min(20000, Number(body.ttlMs) || DEFAULT_LEASE_MS));
      const outcome = await this.ctx.storage.transaction(async txn => {
        const state = await txn.get("quota_state") || { leases: {}, windowStartedAt: now, requestsInWindow: 0 };
        for (const [id, expiresAt] of Object.entries(state.leases)) {
          if (Number(expiresAt) <= now) delete state.leases[id];
        }
        if (now - Number(state.windowStartedAt || 0) >= 1000) {
          state.windowStartedAt = now;
          state.requestsInWindow = 0;
        }
        const active = Object.keys(state.leases).length;
        if (active >= MAX_CONCURRENT_PER_SHARD) {
          await txn.put("quota_state", state);
          return { ok: false, reason: "concurrency", retryAfterMs: 250 };
        }
        if (Number(state.requestsInWindow || 0) >= MAX_REQUESTS_PER_SECOND_PER_SHARD) {
          await txn.put("quota_state", state);
          return { ok: false, reason: "rate", retryAfterMs: Math.max(50, 1000 - (now - state.windowStartedAt)) };
        }
        state.leases[leaseId] = now + ttlMs;
        state.requestsInWindow = Number(state.requestsInWindow || 0) + 1;
        await txn.put("quota_state", state);
        return { ok: true, active: active + 1, expiresAt: now + ttlMs };
      });
      return outcome.ok ? json({ ok: true, leaseId, expiresAt: outcome.expiresAt, active: outcome.active }) :
        json({ ok: false, reason: outcome.reason, retryAfterMs: outcome.retryAfterMs }, 429);
    }
    if (action === "release") {
      const leaseId = String(body?.leaseId || "");
      if (!/^[0-9a-f-]{36}$/i.test(leaseId)) return json({ error: "Invalid lease id" }, 400);
      const outcome = await this.ctx.storage.transaction(async txn => {
        const state = await txn.get("quota_state") || { leases: {}, windowStartedAt: Date.now(), requestsInWindow: 0 };
        const existed = Object.prototype.hasOwnProperty.call(state.leases, leaseId);
        delete state.leases[leaseId];
        await txn.put("quota_state", state);
        return { released: existed, active: Object.keys(state.leases).length };
      });
      return json({ ok: true, ...outcome });
    }
    if (action === "health") {
      const state = await this.ctx.storage.get("quota_state") || { leases: {} };
      const now = Date.now();
      const active = Object.values(state.leases || {}).filter(expiry => Number(expiry) > now).length;
      return json({ ok: true, active, capacity: MAX_CONCURRENT_PER_SHARD });
    }
    return json({ error: "Unknown action" }, 400);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      try {
        const id = env.GATE_SHARDS.idFromName("health-check:0");
        const stub = env.GATE_SHARDS.get(id);
        const leaseResponse = await stub.fetch("https://quota-shard.internal/", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "acquire", ttlMs: 5000 })
        });
        const lease = await leaseResponse.json().catch(() => ({}));
        let released = false;
        if (leaseResponse.ok && lease?.leaseId) {
          const releaseResponse = await stub.fetch("https://quota-shard.internal/", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "release", leaseId: lease.leaseId })
          });
          const release = await releaseResponse.json().catch(() => ({}));
          released = !!(releaseResponse.ok && release?.released);
        }
        const response = await stub.fetch("https://quota-shard.internal/", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "health" })
        });
        const shard = await response.json();
        const ready = !!(leaseResponse.ok && lease?.leaseId && released && response.ok && shard?.ok);
        return json({
          service: "CreatorFlow shared search quota gateway",
          status: ready ? "ready" : "degraded",
          shardCount: SHARD_COUNT,
          maxConcurrentPerShard: MAX_CONCURRENT_PER_SHARD,
          maxConcurrentPerProvider: SHARD_COUNT * MAX_CONCURRENT_PER_SHARD,
          maxReservationsPerSecondPerProvider: SHARD_COUNT * MAX_REQUESTS_PER_SECOND_PER_SHARD,
          durableObject: { reachable: !!(response.ok && shard?.ok), lease_roundtrip: !!(leaseResponse.ok && lease?.leaseId && released), activeLeases: shard?.active ?? null, shardCapacity: shard?.capacity ?? null }
        }, ready ? 200 : 503);
      } catch {
        return json({ service: "CreatorFlow shared search quota gateway", status: "degraded", durableObject: { reachable: false } }, 503);
      }
    }
    if (request.method !== "POST" || !["/lease", "/release"].includes(url.pathname)) {
      return json({ error: "Not found" }, 404);
    }
    let body;
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
    const provider = body?.provider;
    if (!validProvider(provider)) return json({ error: "Invalid provider" }, 400);
    const shard = Number(body?.shard);
    if (url.pathname === "/release") {
      if (!Number.isInteger(shard) || shard < 0 || shard >= SHARD_COUNT) return json({ error: "Invalid shard" }, 400);
      const id = env.GATE_SHARDS.idFromName(provider + ":" + shard);
      const stub = env.GATE_SHARDS.get(id);
      return stub.fetch("https://quota-shard.internal/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "release", leaseId: body.leaseId })
      });
    }
    const start = crypto.getRandomValues(new Uint32Array(1))[0] % SHARD_COUNT;
    const probes = Math.min(4, SHARD_COUNT);
    let lastStatus = 429;
    let retryAfterMs = 250;
    for (let offset = 0; offset < probes; offset++) {
      const selected = (start + offset * 7) % SHARD_COUNT;
      const id = env.GATE_SHARDS.idFromName(provider + ":" + selected);
      const stub = env.GATE_SHARDS.get(id);
      const response = await stub.fetch("https://quota-shard.internal/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "acquire", ttlMs: body.ttlMs })
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.ok) {
        return json({ ok: true, provider, shard: selected, leaseId: result.leaseId, expiresAt: result.expiresAt });
      }
      lastStatus = response.status;
      retryAfterMs = Math.max(retryAfterMs, Number(result.retryAfterMs) || 250);
    }
    return json({ ok: false, code: "PROVIDER_CAPACITY", provider, retryAfterMs }, lastStatus === 429 ? 429 : 503);
  }
};
