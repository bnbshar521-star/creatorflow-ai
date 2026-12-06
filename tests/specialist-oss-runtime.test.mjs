import assert from "node:assert/strict";
import test from "node:test";
import { normalizeOllamaUrl, runAgentTextModel } from "../agent-orchestrator/oss-runtime.js";
import { canUseSpecialistWorker } from "../functions/api/chat.js";

test("specialist Ollama URL accepts HTTPS and local development only", () => {
  assert.equal(normalizeOllamaUrl("https://ollama.example.com/"), "https://ollama.example.com");
  assert.equal(normalizeOllamaUrl("http://127.0.0.1:11434"), "http://127.0.0.1:11434");
  assert.throws(() => normalizeOllamaUrl("http://ollama.example.com"), /HTTPS/);
  assert.throws(() => normalizeOllamaUrl("https://user:pass@ollama.example.com"), /credentials/);
});

test("OSS-only specialist inference fails closed without Ollama", async () => {
  await assert.rejects(() => runAgentTextModel({ OSS_ONLY: "true", AI: { run() { throw new Error("must not run"); } } }, { messages: [] }), /not configured/);
});

test("specialist adapter sends chat to Ollama and returns normalized response", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, init) => {
    captured = { url, init, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ message: { content: "local specialist result" } }), { status: 200 });
  };
  try {
    const result = await runAgentTextModel({ OSS_ONLY: "true", OLLAMA_BASE_URL: "https://ollama.example.com", OLLAMA_MODEL: "qwen3:8b", OLLAMA_API_KEY: "test-token" }, { messages: [{ role: "user", content: "test" }], max_tokens: 444 });
    assert.equal(result.response, "local specialist result");
    assert.equal(result.provider, "ollama");
    assert.equal(captured.url, "https://ollama.example.com/api/chat");
    assert.equal(captured.body.stream, false);
    assert.equal(captured.body.options.num_predict, 444);
    assert.equal(captured.init.headers.Authorization, "Bearer test-token");
    assert.equal(captured.init.redirect, "error");
  } finally { globalThis.fetch = originalFetch; }
});


test("OSS-only mode blocks legacy specialist worker until verified", () => {
  assert.equal(canUseSpecialistWorker({ OSS_ONLY: "true" }), false);
  assert.equal(canUseSpecialistWorker({ OSS_ONLY: "true", OSS_SPECIALISTS_READY: "true" }), true);
  assert.equal(canUseSpecialistWorker({}), true);
});
