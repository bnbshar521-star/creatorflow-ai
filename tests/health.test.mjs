import test from "node:test";
import assert from "node:assert/strict";
import { onRequestGet, onRequestOptions } from "../functions/api/health.js";

const configuredEnv = (documents = 1) => ({
  AI: {}, SEARCH_DB: { prepare: () => ({ first: async () => ({ documents }) }) },
  BUILD_TASKS: {}, WEBSITE_BUILDER: {}, APP_BUILDER: {},
  SUPABASE_SERVICE_ROLE_KEY: "a-secret-value-that-must-never-appear",
  GITHUB_TOKEN: "a-secret-value-that-must-never-appear",
  PROJECTS_GITHUB_REPOSITORY: "example/creatorflow-projects"
});

test("health reports configured bindings without exposing secret values", async () => {
  const secret = "a-secret-value-that-must-never-appear";
  const request = new Request("https://creatorflow-ai-at6.pages.dev/api/health");
  const response = await onRequestGet({ request, env: configuredEnv(3) });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.status, "ready");
  assert.equal(body.search_index_documents, 3);
  assert.equal(body.search_gateway.mode, "bounded_per_isolate");
  assert.equal(body.search_gateway.max_concurrent_providers_per_isolate, 2);
  assert.equal(body.search_gateway.shared_global_rate_limit, false);
  assert.equal(body.checks.search_index_readable, true);
  assert.equal(body.checks.search_index_populated, true);
  assert.equal(body.checks.supabase_service_role_secret, true);
  assert.equal(body.checks.github_token_secret, true);
  assert.equal(JSON.stringify(body).includes(secret), false);
});

test("health reports an empty but readable search index as degraded", async () => {
  const request = new Request("https://creatorflow-ai-at6.pages.dev/api/health");
  const response = await onRequestGet({ request, env: configuredEnv(0) });
  const body = await response.json();
  assert.equal(body.status, "degraded");
  assert.equal(body.search_index_documents, 0);
  assert.equal(body.checks.search_index_readable, true);
  assert.equal(body.checks.search_index_populated, false);
  assert.ok(body.missing.includes("search_index_populated"));
});

test("health identifies missing secrets without returning values", async () => {
  const request = new Request("https://creatorflow-ai-at6.pages.dev/api/health");
  const response = await onRequestGet({ request, env: { AI: {}, SEARCH_DB: { prepare: () => ({ first: async () => ({ documents: 0 }) }) } } });
  const body = await response.json();
  assert.equal(body.status, "needs_configuration");
  assert.ok(body.missing.includes("supabase_service_role_secret"));
  assert.ok(body.missing.includes("github_token_secret"));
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
