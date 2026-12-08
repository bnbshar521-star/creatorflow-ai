import test from "node:test";
import assert from "node:assert/strict";
import { withSharedProviderLease } from "../functions/lib/shared-search-gateway.js";

test("shared gateway lease is released after a successful provider request", async () => {
  const calls = [];
  const binding = { fetch: async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return url.endsWith("/lease") ? Response.json({ ok: true, shard: 3, leaseId: "123e4567-e89b-12d3-a456-426614174000" }) : Response.json({ ok: true });
  }};
  assert.equal(await withSharedProviderLease(binding, "Google Web", async () => "results"), "results");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.provider, "Google Web");
  assert.equal(calls[1].body.shard, 3);
});
test("shared gateway lease is released even if the provider fails", async () => {
  let released = false;
  const binding = { fetch: async url => {
    if (url.endsWith("/lease")) return Response.json({ ok: true, shard: 2, leaseId: "123e4567-e89b-12d3-a456-426614174000" });
    released = true; return Response.json({ ok: true });
  }};
  await assert.rejects(() => withSharedProviderLease(binding, "Bing", async () => { throw new Error("provider down"); }), /provider down/);
  assert.equal(released, true);
});
test("brief shared capacity contention is retried before provider execution", async () => {
  let attempts = 0;
  const binding = { fetch: async (url) => {
    if (url.endsWith("/lease")) {
      attempts++;
      if (attempts < 3) return new Response(JSON.stringify({ ok: false, code: "PROVIDER_CAPACITY", retryAfterMs: 1 }), { status: 429 });
      return Response.json({ ok: true, shard: 1, leaseId: "123e4567-e89b-12d3-a456-426614174000" });
    }
    return Response.json({ ok: true });
  }};
  assert.equal(await withSharedProviderLease(binding, "Brave", async () => "results"), "results");
  assert.equal(attempts, 3);
});
test("persistent capacity rejection prevents provider execution", async () => {
  let called = false;
  let attempts = 0;
  const binding = { fetch: async () => {
    attempts++;
    return new Response(JSON.stringify({ ok: false, code: "PROVIDER_CAPACITY", retryAfterMs: 1 }), { status: 429 });
  }};
  await assert.rejects(() => withSharedProviderLease(binding, "Brave", async () => { called = true; }), error => error.code === "PROVIDER_CAPACITY");
  assert.equal(called, false);
  assert.equal(attempts, 3);
});
test("missing shared binding preserves local fallback behavior", async () => {
  assert.equal(await withSharedProviderLease(null, "Mojeek", async () => "local"), "local");
});
