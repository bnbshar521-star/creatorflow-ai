import assert from "node:assert/strict";
import test from "node:test";
import { getTextModelName, hasTextModel, normalizeServiceBaseUrl, runTextModel } from "../functions/lib/open-source-runtime.js";

test("Ollama is the primary text provider when configured", () => {
  assert.equal(hasTextModel({ OLLAMA_BASE_URL: "https://ollama.example.com" }), true);
  assert.equal(getTextModelName({ OLLAMA_BASE_URL: "https://ollama.example.com" }), "qwen3:8b");
});

test("strict OSS mode refuses managed inference without Ollama", () => {
  assert.equal(hasTextModel({ OSS_ONLY: "true", AI: { run() {} } }), false);
});

test("service URL requires HTTPS except for localhost development", () => {
  assert.equal(normalizeServiceBaseUrl("http://127.0.0.1:11434"), "http://127.0.0.1:11434");
  assert.equal(normalizeServiceBaseUrl("https://ollama.example.com/"), "https://ollama.example.com");
  assert.throws(() => normalizeServiceBaseUrl("http://ollama.example.com"), /HTTPS/);
  assert.throws(() => normalizeServiceBaseUrl("https://user:pass@ollama.example.com"), /credentials/);
});

test("Ollama adapter maps chat messages and model options", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, init) => {
    captured = { url, init, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ message: { content: "Hello from local model" } }), { status: 200 });
  };
  try {
    const result = await runTextModel({ OLLAMA_BASE_URL: "https://ollama.example.com", OLLAMA_MODEL: "qwen3:8b", OLLAMA_API_KEY: "test-secret" }, { messages: [{ role: "user", content: "hello" }], temperature: 0.2, max_tokens: 321 });
    assert.equal(result.response, "Hello from local model");
    assert.equal(result.provider, "ollama");
    assert.equal(captured.url, "https://ollama.example.com/api/chat");
    assert.equal(captured.body.stream, false);
    assert.equal(captured.body.think, false);
    assert.equal(captured.body.options.num_predict, 321);
    assert.equal(captured.body.options.num_ctx, 16384);
    assert.equal(captured.init.headers.Authorization, "Bearer test-secret");
  } finally { globalThis.fetch = originalFetch; }
});
test("Ollama context window can be configured", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (_url, init) => {
    captured = JSON.parse(init.body);
    return new Response(JSON.stringify({ message: { content: "ok" } }), { status: 200 });
  };
  try {
    await runTextModel({ OLLAMA_BASE_URL: "https://ollama.example.com", OLLAMA_NUM_CTX: "32768" }, { messages: [{ role: "user", content: "test" }] });
    assert.equal(captured.options.num_ctx, 32768);
    assert.equal(captured.think, false);
  } finally { globalThis.fetch = originalFetch; }
});
