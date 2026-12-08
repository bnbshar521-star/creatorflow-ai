import test from "node:test";
import assert from "node:assert/strict";
import { fetchWithProviderLease } from "../workers/search-indexer.js";

const leaseId = "123e4567-e89b-12d3-a456-426614174000";

test("scheduled indexer reserves and releases a shared provider lease", async () => {
  const calls = [];
  const env = { SEARCH_GATEWAY: { fetch: async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    return url.endsWith("/lease")
      ? Response.json({ ok: true, shard: 4, leaseId })
      : Response.json({ ok: true });
  }}};
  let requested = false;
  const response = await fetchWithProviderLease(env, "publisher:example.com", "https://example.com/article", {}, async url => {
    requested = true;
    assert.equal(url, "https://example.com/article");
    return new Response("ok", { status: 200 });
  });
  assert.equal(response.status, 200);
  assert.equal(requested, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.provider, "publisher:example.com");
  assert.equal(calls[1].body.shard, 4);
  assert.equal(calls[1].body.leaseId, leaseId);
});

test("scheduled indexer releases its lease when a publisher fetch fails", async () => {
  let released = false;
  const env = { SEARCH_GATEWAY: { fetch: async (url) => {
    if (url.endsWith("/lease")) return Response.json({ ok: true, shard: 1, leaseId });
    released = true;
    return Response.json({ ok: true });
  }}};
  await assert.rejects(() => fetchWithProviderLease(env, "feed:example.com", "https://example.com/rss", {}, async () => {
    throw new Error("upstream failed");
  }), /upstream failed/);
  assert.equal(released, true);
});

test("scheduled indexer fails closed when the shared gateway rejects capacity", async () => {
  let upstreamCalled = false;
  const env = { SEARCH_GATEWAY: { fetch: async () => new Response(JSON.stringify({ ok: false, code: "PROVIDER_CAPACITY" }), { status: 429 }) }};
  await assert.rejects(() => fetchWithProviderLease(env, "publisher:example.com", "https://example.com", {}, async () => {
    upstreamCalled = true;
    return new Response("should not happen");
  }), error => error.code === "PROVIDER_CAPACITY");
  assert.equal(upstreamCalled, false);
});

test("scheduled indexer refuses to bypass the shared gateway when unconfigured", async () => {
  await assert.rejects(() => fetchWithProviderLease({}, "publisher:example.com", "https://example.com"), /SEARCH_GATEWAY binding is required/);
});
