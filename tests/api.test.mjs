import assert from "node:assert/strict";
import test from "node:test";

import { onRequestPost as chatPost, onRequestOptions as chatOptions, detectAgent } from "../functions/api/chat.js";
import { onRequestPost as builderPost, onRequestOptions as builderOptions, detectBuilderKind, validateBuilderFiles, canUseOpenSourceBuilder } from "../functions/api/build-plan.js";
import { onRequestPost as builderTaskPost, canStartOpenSourceBuildTask } from "../functions/api/build-task.js";
import { onRequestGet as healthGet } from "../functions/api/health.js";
import { onRequestPost as researchPost, onRequestOptions as researchOptions } from "../functions/api/research.js";
import { onRequestPost as speechPost, onRequestOptions as speechOptions } from "../functions/api/speech.js";
import { onRequestGet as workspaceGet, onRequestPost as workspacePost, onRequestPatch as workspacePatch, onRequestOptions as workspaceOptions, safePath, validateWorkspaceFiles } from "../functions/api/project-files.js";

const origin = "https://creatorflow-ai-at6.pages.dev";

function request(path, { method = "POST", headers = {}, body } = {}) {
  return new Request(`https://creatorflow-ai-at6.pages.dev${path}`, {
    method,
    headers: { Origin: origin, ...headers },
    body
  });
}

test("chat API rejects requests without a signed-in session", async () => {
  const response = await chatPost({ request: request("/api/chat", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Build a website" }] })
  }), env: {} });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).code, "AUTH_REQUIRED");
});

test("Live research API rejects requests without a signed-in Google session", async () => {
  const response = await researchPost({ request: request("/api/research", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: "latest technology news" })
  }), env: {} });
  assert.equal(response.status, 401);
});

test("Speech API requires a signed-in Google account", async () => {
  const response = await speechPost({ request: request("/api/speech", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "synthesize", text: "Hello from CreatorFlow" })
  }), env: { AI: { run: async () => new Uint8Array([1, 2, 3]) } } });
  assert.equal(response.status, 401);
});

test("Speech API keeps metered inference disabled unless explicitly enabled", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    if (String(input).includes("/auth/v1/user")) {
      return Response.json({ id: "test-user", app_metadata: { provider: "google" } });
    }
    throw new Error("Unexpected fetch");
  };
  let modelCalled = false;
  try {
    const response = await speechPost({ request: request("/api/speech", {
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
      body: JSON.stringify({ action: "synthesize", text: "Hello" })
    }), env: { AI: { run: async () => { modelCalled = true; return new Uint8Array([1]); } } } });
    const data = await response.json();
    assert.equal(response.status, 503);
    assert.equal(data.code, "SPEECH_AI_DISABLED");
    assert.equal(modelCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Speech API transcribes uploaded audio with multilingual Whisper", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    if (String(input).includes("/auth/v1/user")) {
      return Response.json({ id: "test-user", app_metadata: { provider: "google" } });
    }
    throw new Error("Unexpected fetch");
  };
  let calledModel = "";
  let modelInput = null;
  try {
    const form = new FormData();
    form.append("audio", new Blob([new Uint8Array([1, 2, 3, 4])], { type: "audio/webm" }), "voice.webm");
    form.append("language", "ar");
    const response = await speechPost({ request: request("/api/speech", {
      headers: { Authorization: "Bearer test-token" },
      body: form
    }), env: { SPEECH_AI_ENABLED: "true", AI: { run: async (model, input) => {
      calledModel = model;
      modelInput = input;
      return { text: "مرحبا بكم", word_count: 2, transcription_info: { language: "ar" }, segments: [] };
    } } } });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(calledModel, "@cf/openai/whisper-large-v3-turbo");
    assert.equal(modelInput.language, "ar");
    assert.equal(data.text, "مرحبا بكم");
    assert.equal(data.provider, "Cloudflare Workers AI Whisper");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Speech API generates MP3 audio for supported English text", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    if (String(input).includes("/auth/v1/user")) {
      return Response.json({ id: "test-user", app_metadata: { provider: "google" } });
    }
    throw new Error("Unexpected fetch");
  };
  let calledModel = "";
  try {
    const response = await speechPost({ request: request("/api/speech", {
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
      body: JSON.stringify({ action: "synthesize", text: "Hello from CreatorFlow" })
    }), env: { SPEECH_AI_ENABLED: "true", AI: { run: async (model) => {
      calledModel = model;
      return new Uint8Array([73, 68, 51, 4]);
    } } } });
    assert.equal(response.status, 200);
    assert.equal(calledModel, "@cf/deepgram/aura-2-en");
    assert.equal(response.headers.get("Content-Type"), "audio/mpeg");
    assert.deepEqual(Array.from(new Uint8Array(await response.arrayBuffer())), [73, 68, 51, 4]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Speech API does not misroute Arabic text to an English voice model", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    if (String(input).includes("/auth/v1/user")) {
      return Response.json({ id: "test-user", app_metadata: { provider: "google" } });
    }
    throw new Error("Unexpected fetch");
  };
  let modelCalled = false;
  try {
    const response = await speechPost({ request: request("/api/speech", {
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
      body: JSON.stringify({ action: "synthesize", text: "مرحبا" })
    }), env: { SPEECH_AI_ENABLED: "true", AI: { run: async () => { modelCalled = true; return new Uint8Array([1]); } } } });
    const data = await response.json();
    assert.equal(response.status, 422);
    assert.equal(data.code, "ARABIC_TTS_NOT_AVAILABLE");
    assert.equal(modelCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Speech API rejects unsupported origins and handles preflight", async () => {
  const blocked = await speechPost({ request: new Request("https://creatorflow-ai-at6.pages.dev/api/speech", {
    method: "POST",
    headers: { Origin: "https://attacker.example", "Content-Type": "application/json" },
    body: JSON.stringify({ action: "synthesize", text: "Hello" })
  }), env: {} });
  const preflight = await speechOptions({ request: request("/api/speech", { method: "OPTIONS" }) });
  assert.equal(blocked.status, 403);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), origin);
});

test("Live research falls back to Tavily when the private index has no matches", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("/auth/v1/user")) {
      return Response.json({ id: "test-user", app_metadata: { provider: "google" } });
    }
    if (url.includes("api.tavily.com/search")) {
      return Response.json({ results: [{ title: "Fresh result", url: "https://example.com/article", content: "Current source excerpt" }] });
    }
    throw new Error("Unexpected fetch: " + url);
  };
  try {
    const db = { prepare: () => ({ bind: () => ({ all: async () => ({ results: [] }) }) }) };
    const response = await researchPost({ request: request("/api/research", {
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
      body: JSON.stringify({ query: "latest technology update" })
    }), env: { SEARCH_DB: db, TAVILY_API_KEY: "test-key" } });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.provider, "Tavily");
    assert.equal(data.results[0].title, "Fresh result");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Live research fails over from unavailable Tavily to Google Search", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("/auth/v1/user")) {
      return Response.json({ id: "test-user", app_metadata: { provider: "google" } });
    }
    if (url.includes("api.tavily.com/search")) {
      return new Response("temporarily unavailable", { status: 503 });
    }
    if (url.includes("googleapis.com/customsearch/v1")) {
      return Response.json({ items: [{ title: "Google result", link: "https://example.com/google", snippet: "Verified excerpt" }] });
    }
    throw new Error("Unexpected fetch: " + url);
  };
  try {
    const db = { prepare: () => ({ bind: () => ({ all: async () => ({ results: [] }) }) }) };
    const response = await researchPost({ request: request("/api/research", {
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
      body: JSON.stringify({ query: "latest technology update" })
    }), env: {
      SEARCH_DB: db,
      TAVILY_API_KEY: "test-key",
      GOOGLE_SEARCH_API_KEY: "google-key",
      GOOGLE_SEARCH_ENGINE_ID: "engine-id"
    } });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.provider, "Google Programmable Search");
    assert.equal(data.results[0].title, "Google result");
    assert.ok(calls.some((url) => url.includes("api.tavily.com/search")));
    assert.ok(calls.some((url) => url.includes("googleapis.com/customsearch/v1")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Live research reports an empty private index without pretending it found sources", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    if (String(input).includes("/auth/v1/user")) {
      return Response.json({ id: "test-user", app_metadata: { provider: "google" } });
    }
    throw new Error("No external provider should be called.");
  };
  try {
    const db = { prepare: () => ({ bind: () => ({ all: async () => ({ results: [] }) }) }) };
    const response = await researchPost({ request: request("/api/research", {
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
      body: JSON.stringify({ query: "a topic without indexed documents" })
    }), env: { SEARCH_DB: db } });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.indexStatus, "warming_up");
    assert.deepEqual(data.results, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Live research API blocks unapproved origins and supports CORS preflight", async () => {
  const blocked = await researchPost({ request: new Request("https://creatorflow-ai-at6.pages.dev/api/research", {
    method: "POST",
    headers: { Origin: "https://attacker.example", "Content-Type": "application/json" },
    body: JSON.stringify({ query: "latest technology news" })
  }), env: {} });
  const preflight = await researchOptions({ request: request("/api/research", { method: "OPTIONS" }) });
  assert.equal(blocked.status, 403);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), origin);
});

test("Builder API rejects requests without a signed-in session", async () => {
  const response = await builderPost({ request: request("/api/build-plan", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: "Build a responsive business website" })
  }), env: {} });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).code, "AUTH_REQUIRED");
});

test("chat API blocks an unapproved browser origin", async () => {
  const response = await chatPost({ request: new Request("https://creatorflow-ai-at6.pages.dev/api/chat", {
    method: "POST",
    headers: { Origin: "https://attacker.example", "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "hello" }] })
  }), env: {} });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "Origin not allowed.");
});

test("Builder API blocks an unapproved browser origin", async () => {
  const response = await builderPost({ request: new Request("https://creatorflow-ai-at6.pages.dev/api/build-plan", {
    method: "POST",
    headers: { Origin: "https://attacker.example", "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: "Build a website" })
  }), env: {} });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "Origin not allowed.");
});

test("chat API answers CORS preflight without starting inference", async () => {
  const response = await chatOptions({ request: request("/api/chat", { method: "OPTIONS" }) });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
});

test("Builder API answers CORS preflight without starting inference", async () => {
  const response = await builderOptions({ request: request("/api/build-plan", { method: "OPTIONS" }) });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
});


test("intent router selects the dedicated website and application builders", () => {
  assert.equal(detectAgent("Create a responsive website for my portfolio"), "website_builder");
  assert.equal(detectAgent("Build a mobile app with user accounts and a database"), "app_builder");
  assert.equal(detectAgent("Build a full-stack e-commerce store with cart, checkout, orders, and admin dashboard"), "app_builder");
  assert.equal(detectAgent("Create an online store with inventory management"), "app_builder");
  assert.equal(detectAgent("أنشئ متجر إلكتروني لبيع الهواتف مع سلة مشتريات ولوحة تحكم"), "app_builder");
  assert.equal(detectAgent("Create an e-commerce marketing strategy"), "ecommerce");
  assert.equal(detectAgent("اكتب وصف منتج وخطة تسويق لمتجر إلكتروني"), "ecommerce");
});

test("intent router selects the file analyst for attached text files", () => {
  assert.equal(detectAgent("Please review this file:\\n\\n--- Attached file: notes.txt ---\\nSome content\\n--- End of notes.txt ---"), "file_analysis");
});

test("intent router selects data, design, audio, video, and marketing specialists", () => {
  assert.equal(detectAgent("Analyze this dataset and make a chart"), "data_analysis");
  assert.equal(detectAgent("Create a UX wireframe and design system"), "design");
  assert.equal(detectAgent("Prepare an audio narration and SSML"), "audio");
  assert.equal(detectAgent("Create a video storyboard with scenes"), "video");
  assert.equal(detectAgent("Make a marketing campaign plan"), "marketing");
});

test("Builder chooses the dedicated app or website specialist", () => {
  assert.equal(detectBuilderKind("Build a SaaS dashboard with a database"), "app_builder");
  assert.equal(detectBuilderKind("صمم لي تطبيق لإدارة الحسابات"), "app_builder");
  assert.equal(detectBuilderKind("Create a responsive portfolio website"), "website_builder");
  assert.equal(detectBuilderKind("Build a website for my shop", "web_application"), "website_builder");
  assert.equal(detectBuilderKind("Build a full-stack e-commerce store with authentication, cart, checkout, orders, and admin dashboard"), "app_builder");
  assert.equal(detectBuilderKind("Create an online store with inventory and order management"), "app_builder");
  assert.equal(detectBuilderKind("أنشئ متجر إلكتروني لبيع الهواتف"), "app_builder");
  assert.equal(detectBuilderKind("Create a simple landing page for my shop"), "website_builder");
});

test("Builder file validation rejects unsafe and oversized paths", () => {
  const result = validateBuilderFiles([
    { path: "index.html", content: "<main>ok</main>" },
    { path: "../private.txt", content: "bad" },
    { path: "/root.txt", content: "bad" },
    { path: ".env.local", content: "SECRET=x" },
    { path: "src\\\\bad.js", content: "bad" },
    { path: "index.html", content: "duplicate" },
    { path: "src/app.js", content: "console.log('ok')" }
  ]);
  assert.deepEqual(result.files.map((file) => file.path), ["index.html", "src/app.js"]);
  assert.equal(result.rejected, 5);
  assert.equal(result.totalCharacters, 32);
});

test("Builder file validation rejects files beyond per-file and total output limits", () => {
  const tooLarge = validateBuilderFiles([{ path: "large.txt", content: "x".repeat(30001) }]);
  assert.equal(tooLarge.files.length, 0);
  assert.equal(tooLarge.rejected, 1);
  const tooMuch = validateBuilderFiles([
    { path: "a.txt", content: "a".repeat(30000) },
    { path: "b.txt", content: "b".repeat(30000) },
    { path: "c.txt", content: "c".repeat(30000) },
    { path: "d.txt", content: "d".repeat(30000) },
    { path: "e.txt", content: "e".repeat(10000) }
  ]);
  assert.equal(tooMuch.files.length, 0);
  assert.equal(tooMuch.rejected, 5);
});

test("Project workspace APIs require a signed-in Google session", async () => {
  const get = await workspaceGet({ request: request("/api/project-files", { method: "GET" }) });
  const post = await workspacePost({ request: request("/api/project-files", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Test", files: [{ path: "index.html", content: "<h1>Test</h1>" }] })
  }) });
  const patch = await workspacePatch({ request: request("/api/project-files", {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ project_id: "00000000-0000-0000-0000-000000000000", path: "index.html", content: "<h1>Updated</h1>" })
  }) });
  assert.equal(get.status, 401);
  assert.equal(post.status, 401);
  assert.equal(patch.status, 401);
});

test("Project workspace rejects unapproved origins and supports CORS preflight", async () => {
  const blocked = await workspaceGet({ request: new Request("https://creatorflow-ai-at6.pages.dev/api/project-files", {
    method: "GET", headers: { Origin: "https://attacker.example" }
  }) });
  const preflight = await workspaceOptions({ request: request("/api/project-files", { method: "OPTIONS" }) });
  assert.equal(blocked.status, 403);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), origin);
});

test("Project workspace validates relative paths and rejects secret or traversal paths", () => {
  assert.equal(safePath("src/index.html"), true);
  assert.equal(safePath("../outside.html"), false);
  assert.equal(safePath("/absolute.html"), false);
  assert.equal(safePath("src\\\\escape.js"), false);
  assert.equal(safePath(".env.local"), false);
  assert.equal(safePath("config/secrets.json"), false);
  const valid = validateWorkspaceFiles([
    { path: "index.html", content: "<h1>ok</h1>" },
    { path: "styles.css", content: "body{margin:0}" }
  ]);
  assert.equal(valid.files.length, 2);
  assert.equal(valid.total, 25);
  assert.ok(validateWorkspaceFiles([{ path: "../bad", content: "x" }]).error);
  assert.ok(validateWorkspaceFiles([{ path: "empty.txt", content: "" }]).error);
});

test("Project workspace enforces file count, per-file and total size limits", () => {
  assert.ok(validateWorkspaceFiles(Array.from({length:21},(_,i)=>({path:`f${i}.txt`,content:"x"}))).error);
  assert.ok(validateWorkspaceFiles([{path:"large.txt",content:"x".repeat(30001)}]).error);
  assert.ok(validateWorkspaceFiles(Array.from({length:5},(_,i)=>({path:`f${i}.txt`,content:"x".repeat(25000)}))).error);
});


test("background Builder requires a verified self-hosted model in strict OSS mode", async () => {
  assert.equal(canStartOpenSourceBuildTask({ OSS_ONLY: "true" }), false);
  assert.equal(canStartOpenSourceBuildTask({ OSS_ONLY: "true", OLLAMA_MODEL: "qwen3:8b", OSS_SPECIALISTS_READY: "true" }), false);
  assert.equal(canStartOpenSourceBuildTask({ OSS_ONLY: "true", OLLAMA_BASE_URL: "https://ollama.example.com", OSS_SPECIALISTS_READY: "true" }), true);

  const originalFetch = globalThis.fetch;
  let taskBindingCalled = false;
  globalThis.fetch = async () => Response.json({ id: "test-user", app_metadata: { provider: "google" } });
  try {
    const response = await builderTaskPost({
      request: request("/api/build-task", {
        headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
        body: JSON.stringify({ prompt: "Build a responsive website" })
      }),
      env: {
        OSS_ONLY: "true",
        BUILD_TASKS: {
          idFromName() { taskBindingCalled = true; return "task"; },
          get() { taskBindingCalled = true; return {}; }
        }
      }
    });
    const data = await response.json();
    assert.equal(response.status, 503);
    assert.equal(data.code, "OPEN_SOURCE_BUILDER_NOT_CONFIGURED");
    assert.equal(taskBindingCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("health diagnostics require an authenticated Google session", async () => {
  const response = await healthGet({ request: request("/api/health", { method: "GET" }), env: {} });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).code, "AUTH_REQUIRED");
});

test("health diagnostics probe Ollama and report readiness without exposing secrets", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/auth/v1/user")) {
      return Response.json({ id: "test-user", app_metadata: { provider: "google" } });
    }
    if (String(url) === "https://ollama.example.com/api/tags") {
      return Response.json({ models: [{ name: "qwen3:8b" }] });
    }
    throw new Error("Unexpected health probe");
  };
  try {
    const response = await healthGet({
      request: request("/api/health", { method: "GET", headers: { Authorization: "Bearer test-token" } }),
      env: {
        OSS_ONLY: "true",
        OSS_SPECIALISTS_READY: "true",
        OLLAMA_BASE_URL: "https://ollama.example.com",
        OLLAMA_MODEL: "qwen3:8b",
        OLLAMA_API_KEY: "secret-must-not-appear",
        BUILD_TASKS: {},
        BUILDER_ARCHITECT: {},
        BUILDER_QUALITY: {},
        WEBSITE_BUILDER: {},
        APP_BUILDER: {},
        MESSAGE_ANALYZER: {},
        INTENT_ANALYZER: {},
        TASK_PLANNER: {},
        FACT_CHECKER: {},
        QUALITY_CONTROLLER: {},
        SEARCH_DB: {},
        SEARXNG_BASE_URL: "https://search.example.com"
      }
    });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.status, "core_ready");
    assert.equal(data.services.central_model.status, "ready");
    assert.equal(data.services.specialist_agents.status, "ready");
    assert.equal(data.services.website_app_builder.status, "configured");
    assert.equal(data.services.live_search.status, "configured");
    assert.equal(JSON.stringify(data).includes("secret-must-not-appear"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("synchronous Builder requires an explicitly ready self-hosted Ollama endpoint in strict OSS mode", () => {
  assert.equal(canUseOpenSourceBuilder({ OSS_ONLY: "true" }), false);
  assert.equal(canUseOpenSourceBuilder({ OSS_ONLY: "true", OLLAMA_MODEL: "qwen3:8b", OSS_SPECIALISTS_READY: "true" }), false);
  assert.equal(canUseOpenSourceBuilder({ OSS_ONLY: "true", OLLAMA_BASE_URL: "https://ollama.example.com", OSS_SPECIALISTS_READY: "false" }), false);
  assert.equal(canUseOpenSourceBuilder({ OSS_ONLY: "true", OLLAMA_BASE_URL: "https://ollama.example.com", OSS_SPECIALISTS_READY: "true" }), true);
  assert.equal(canUseOpenSourceBuilder({ OSS_ONLY: "false" }), true);
});
