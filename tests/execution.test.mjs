import test from "node:test";
import assert from "node:assert/strict";
import { onRequestPost, onRequestOptions } from "../functions/api/execution.js";

test("execution bridge requires a signed-in Google session", async () => {
  const request = new Request("https://creatorflow-ai-at6.pages.dev/api/execution", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://creatorflow-ai-at6.pages.dev" },
    body: JSON.stringify({ files: [{ path: "index.html", content: "<h1>demo</h1>" }] })
  });
  const response = await onRequestPost({ request, env: {} });
  const body = await response.json();
  assert.equal(response.status, 401);
  assert.match(body.error, /Sign in/i);
});

test("execution bridge rejects untrusted origins before processing", async () => {
  const request = new Request("https://creatorflow-ai-at6.pages.dev/api/execution", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://attacker.example" },
    body: JSON.stringify({})
  });
  const response = await onRequestPost({ request, env: {} });
  assert.equal(response.status, 403);
});

test("execution bridge preflight is available without credentials", async () => {
  const request = new Request("https://creatorflow-ai-at6.pages.dev/api/execution", { method: "OPTIONS" });
  const response = await onRequestOptions({ request });
  assert.equal(response.status, 204);
});
