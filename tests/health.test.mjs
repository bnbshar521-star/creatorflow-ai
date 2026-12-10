import test from "node:test";
import assert from "node:assert/strict";
import { onRequestGet, onRequestOptions } from "../functions/api/health.js";

const configuredEnv = (documents = 1) => ({
  AI: {}, SEARCH_DB: { prepare: () => ({ first: async () => ({ documents }) }) },
  BUILD_TASKS: {}, WEBSITE_BUILDER: {}, APP_BUILDER: {},
  SEARCH_GATEWAY: {
    fetch: async () => new Response(JSON.stringify({
      status: "ready",
      durableObject: { reachable: true, lease_roundtrip: true }
    }), { status: 200, headers: { "Content-Type": "application/json" } })
  },
  SUPABASE_SERVICE_ROLE_KEY: "a-secret-value-that-must-never-appear",
  GITHUB_TOKEN: "a-secret-value-that-must-never-appear",
  PROJECTS_GITHUB_REPOSITORY: "example/creatorflow-projects",
  CLOUDFLARE_API_TOKEN: "cloudflare-pages-token-must-never-appear",
});

async function withGitHubMock(run) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.startsWith("https://api.github.com/repos/")) {
      return new Response(JSON.stringify({ permissions: { push: true } }), {
        status: 200, headers: { "Content-Type": "application/json" }
      });
    }
    return originalFetch(input);
  };
  try { return await run(); }
  finally { globalThis.fetch = originalFetch; }
}

test("health reports configured bindings without exposing secret values", async () => {
  await withGitHubMock(async () => {
    const secret = "a-secret-value-that-must-never-appear";
    const request = new Request("https://creatorflow-ai-at6.pages.dev/api/health");
    const response = await onRequestGet({ request, env: configuredEnv(3) });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.status, "ready");
    assert.equal(body.search_index_documents, 3);
    assert.equal(body.search_gateway.mode, "shared_sharded_durable_objects");
    assert.equal(body.search_gateway.max_concurrent_providers_per_isolate, 2);
    assert.equal(body.search_gateway.shared_global_rate_limit, true);
    assert.equal(body.search_gateway.shared_gateway_status, "ready");
    assert.equal(body.search_gateway.durable_object_reachable, true);
    assert.equal(body.search_gateway.shared_gateway_lease_roundtrip, true);
    assert.equal(body.checks.search_index_readable, true);
    assert.equal(body.checks.search_index_populated, true);
    assert.equal(body.checks.supabase_service_role_secret, true);
    assert.equal(body.checks.github_token_secret, true);
    assert.equal(body.checks.github_repository_access, true);
    assert.equal(body.checks.github_repository_write_access, true);
    assert.equal(body.checks.cloudflare_account_id, true);
    assert.equal(body.checks.independent_pages_deployment, true);
    assert.equal(JSON.stringify(body).includes("cloudflare-pages-token-must-never-appear"), false);
    assert.equal(body.checks.independent_pages_deployment, true);
    assert.equal(JSON.stringify(body).includes("cloudflare-pages-token-must-never-appear"), false);
    assert.equal(JSON.stringify(body).includes(secret), false);
  });
});

test("health reports an empty but readable search index as degraded", async () => {
  await withGitHubMock(async () => {
    const request = new Request("https://creatorflow-ai-at6.pages.dev/api/health");
    const response = await onRequestGet({ request, env: configuredEnv(0) });
    const body = await response.json();
    assert.equal(body.status, "degraded");
    assert.equal(body.search_index_documents, 0);
    assert.equal(body.checks.search_index_readable, true);
    assert.equal(body.checks.search_index_populated, false);
    assert.ok(body.missing.includes("search_index_populated"));
  });
});

test("health identifies missing secrets without returning values", async () => {
  const request = new Request("https://creatorflow-ai-at6.pages.dev/api/health");
  const response = await onRequestGet({ request, env: { AI: {}, SEARCH_DB: { prepare: () => ({ first: async () => ({ documents: 0 }) }) } } });
  const body = await response.json();
  assert.equal(body.status, "needs_configuration");
  assert.ok(body.missing.includes("supabase_service_role_secret"));
  assert.ok(body.missing.includes("github_token_secret"));
  assert.ok(body.missing.includes("cloudflare_pages_token_secret"));
});

test("strict OSS health does not treat managed Workers AI as a fallback", async () => {
  const env = {
    ...configuredEnv(2),
    OSS_ONLY: "true",
    OLLAMA_BASE_URL: "",
    AI: { run: async () => ({ response: "managed model" }) }
  };
  const request = new Request("https://creatorflow-ai-at6.pages.dev/api/health");
  const response = await onRequestGet({ request, env });
  const body = await response.json();
  assert.equal(body.checks.ai, false);
  assert.equal(body.status, "needs_configuration");
  assert.ok(body.missing.includes("ai"));
});

test("health rejects untrusted origins", async () => {
  const request = new Request("https://creatorflow-ai-at6.pages.dev/api/health", {
    headers: { Origin: "https://attacker.example" }
  });
  const response = await onRequestGet({ request, env: {} });
  assert.equal(response.status, 403);
});

test("health preflight responds without requiring secrets", async () => {
  const request = new Request("https://creatorflow-ai-at6.pages.dev/api/health", { method: "OPTIONS" });
  const response = await onRequestOptions({ request });
  assert.equal(response.status, 204);
});


test("health accepts self-hosted Ollama when managed Workers AI is disabled", async () => {
  await withGitHubMock(async () => {
    const env = {
      ...configuredEnv(2),
      AI: undefined,
      OSS_ONLY: "true",
      OLLAMA_BASE_URL: "https://ollama.example.test"
    };
    const request = new Request("https://creatorflow-ai-at6.pages.dev/api/health");
    const response = await onRequestGet({ request, env });
    const body = await response.json();
    assert.equal(body.checks.ai, true);
    assert.equal(body.status, "ready");
  });
});
