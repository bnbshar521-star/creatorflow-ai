import assert from "node:assert/strict";
import test from "node:test";
import { runSelfHostedWhisper } from "../functions/lib/whisper-runtime.js";

test("self-hosted Whisper sends multipart audio with bearer authentication", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, init) => {
    captured = { url, init, model: init.body.get("model"), language: init.body.get("language") };
    return new Response(JSON.stringify({ text: "مرحبا", language: "ar" }), { status: 200 });
  };
  try {
    const file = new File([new Uint8Array([1,2,3])], "sample.webm", { type: "audio/webm" });
    const result = await runSelfHostedWhisper({ WHISPER_BASE_URL: "https://speech.example.com", WHISPER_API_KEY: "test-key" }, file, "ar");
    assert.equal(result.text, "مرحبا");
    assert.equal(result.language, "ar");
    assert.equal(captured.url, "https://speech.example.com/v1/audio/transcriptions");
    assert.equal(captured.model, "whisper-1");
    assert.equal(captured.language, "ar");
    assert.equal(captured.init.headers.Authorization, "Bearer test-key");
    assert.equal(captured.init.redirect, "error");
  } finally { globalThis.fetch = originalFetch; }
});

test("self-hosted Whisper requires a secure service URL", async () => {
  const file = new File([new Uint8Array([1])], "sample.wav", { type: "audio/wav" });
  await assert.rejects(() => runSelfHostedWhisper({ WHISPER_BASE_URL: "http://speech.example.com" }, file), /HTTPS/);
});

test("self-hosted Whisper rejects empty transcripts", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ text: " " }), { status: 200 });
  try {
    const file = new File([new Uint8Array([1])], "sample.wav", { type: "audio/wav" });
    await assert.rejects(() => runSelfHostedWhisper({ WHISPER_BASE_URL: "https://speech.example.com" }, file), /empty transcript/);
  } finally { globalThis.fetch = originalFetch; }
});
