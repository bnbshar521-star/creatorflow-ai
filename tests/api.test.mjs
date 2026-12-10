import assert from "node:assert/strict";
import test from "node:test";

import { onRequestPost as chatPost, onRequestOptions as chatOptions, detectAgent } from "../functions/api/chat.js";
import { onRequestPost as builderPost, onRequestOptions as builderOptions, detectBuilderKind, validateBuilderFiles } from "../functions/api/build-plan.js";
import { checkProjectFiles } from "../functions/lib/project-check.js";
import { onRequestPost as researchPost, onRequestOptions as researchOptions } from "../functions/api/research.js";
import { onRequestPost as speechPost, onRequestOptions as speechOptions } from "../functions/api/speech.js";
import { onRequestGet as workspaceGet, onRequestPost as workspacePost, onRequestPatch as workspacePatch, onRequestOptions as workspaceOptions, safePath, validateWorkspaceFiles } from "../functions/api/project-files.js";

const origin = "https://creatorflow-ai-at6.pages.dev";

test("project audit rejects an HTML file truncated in the middle of a tag", () => {
  const result = checkProjectFiles([
    { path: "index.html", content: '<!doctype html><html><head></head><body><main><footer class="site-footer"' },
    { path: "style.css", content: "body { margin: 0; }" }
  ]);
  assert.equal(result.passed, false);
  assert.ok(result.errors.join(" ").includes("incomplete HTML tag") || result.errors.join(" ").includes("unclosed HTML container tags"));
});

test("project audit rejects unclosed semantic and layout containers", () => {
  const result = checkProjectFiles([
    { path: "index.html", content: "<!doctype html><html><head></head><body><main><section><footer>End</footer></main></body></html>" },
    { path: "style.css", content: "body { margin: 0; }" }
  ]);
  assert.equal(result.passed, false);
  assert.ok(result.errors.join(" ").includes("closes </main> before closing <section>"));
});

test("project audit accepts balanced HTML containers", () => {
  const result = checkProjectFiles([
    { path: "index.html", content: "<!doctype html><html><head></head><body><main><section><footer>End</footer></section></main></body></html>" },
    { path: "style.css", content: "body { margin: 0; }" }
  ]);
  assert.equal(result.passed, true);
});

function request(path, { method = "POST", headers = {}, body } = {}) {
  return new Request(`https://creatorflow-ai-at6.pages.dev${path}`, {
    method,
    headers: { Origin: origin, ...headers },
    body
  });
}

function verifiedArticle(title) {
  const published = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const paragraph = "This independently published article explains the topic with supporting context, factual details, and a clear description of the reported development. ";
  const article = paragraph.repeat(8);
  const response = new Response(`<!doctype html><html><head><meta property="og:title" content="${title}"><meta property="article:published_time" content="${published}"></head><body><main><article>${article}</article></main></body></html>`, {
    headers: { "Content-Type": "text/html; charset=utf-8" }
  });
  // Fetch responses in production expose their final URL; model that in this unit-test fixture.
  Object.defineProperty(response, "url", { value: "https://example.com/article" });
  return response;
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

test("Live current-news discovery can use Tavily when the private index has no matches", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("/auth/v1/user")) {
      return Response.json({ id: "test-user", app_metadata: { provider: "google" } });
    }
    if (url.includes("api.tavily.com/search")) {
      return Response.json({ results: [{ title: "Fresh result", url: "https://example.com/article", content: "Current source excerpt" }] });
    }
    if (url === "https://example.com/article") return verifiedArticle("Fresh result");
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
    assert.equal(data.provider, "Live search providers + publisher verification");
    assert.equal(data.results[0].title, "Fresh result");
    assert.ok(data.results.length > 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Live research rejects private IP results and unsafe redirect destinations", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("/auth/v1/user")) {
      return Response.json({ id: "test-user", app_metadata: { provider: "google" } });
    }
    if (url.includes("api.tavily.com/search")) {
      return Response.json({ results: [
        { title: "Private address", url: "https://169.254.169.254/latest/meta-data", content: "candidate" },
        { title: "Redirecting page", url: "https://public.example/redirect", content: "candidate" }
      ] });
    }
    if (url === "https://public.example/redirect") {
      return new Response(null, { status: 302, headers: { Location: "http://127.0.0.1/private" } });
    }
    if (url.includes("html.duckduckgo.com/html/")) {
      return new Response("<html><body>No matching public results</body></html>", {
        headers: { "Content-Type": "text/html; charset=utf-8" }
      });
    }
    throw new Error("Unexpected fetch: " + url);
  };
  try {
    const response = await researchPost({ request: request("/api/research", {
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
      body: JSON.stringify({ query: "security research sources" })
    }), env: { TAVILY_API_KEY: "test-key" } });
    const data = await response.json();
    assert.equal(response.status, 502);
    assert.equal(data.code, "NO_VERIFIED_SOURCES");
    assert.ok(calls.includes("https://public.example/redirect"));
    assert.equal(calls.some((url) => url.includes("169.254.169.254") || url.includes("127.0.0.1")), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Live current-news discovery queries configured Google Search alongside other providers", async () => {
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
    if (url === "https://example.com/google") return verifiedArticle("Google result");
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
    assert.equal(data.provider, "Live search providers + publisher verification");
    assert.equal(data.results[0].title, "Google result");
    assert.ok(calls.some((url) => url.includes("api.tavily.com/search")));
    assert.ok(calls.some((url) => url.includes("googleapis.com/customsearch/v1")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Live research uses Google Web HTML as a verified fallback when API and aggregators are unavailable", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("/auth/v1/user")) {
      return Response.json({ id: "test-user", app_metadata: { provider: "google" } });
    }
    if (url.includes("searx.space/data/instances.json")) throw new Error("registry unavailable");
    if (url.includes("html.duckduckgo.com/html/") || url.includes("lite.duckduckgo.com/lite/")) {
      return new Response("<html><body>No matching public results</body></html>", {
        headers: { "Content-Type": "text/html; charset=utf-8" }
      });
    }
    if (url.includes("google.com/search")) {
      return new Response('<html><body><a href="https://example.com/google-web"><h3>Google Web result</h3></a><div class="VwiC3b">A useful search excerpt.</div></body></html>', {
        headers: { "Content-Type": "text/html; charset=utf-8" }
      });
    }
    if (url === "https://example.com/google-web") return verifiedArticle("Google Web result");
    if (url.includes("bing.com/search") || url.includes("search.brave.com/search") || url.includes("mojeek.com/search")) {
      throw new Error("search provider unavailable");
    }
    throw new Error("Unexpected fetch: " + url);
  };
  try {
    const response = await researchPost({ request: request("/api/research", {
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
      body: JSON.stringify({ query: "explain quantum computing" })
    }), env: {} });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.provider, "Google Web (HTML)");
    assert.equal(data.results[0].title, "Google Web result");
    assert.ok(calls.some((url) => url.includes("google.com/search")));
    assert.ok(calls.includes("https://example.com/google-web"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Live research returns an explicit no-verified-sources error when index and public search are empty", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("/auth/v1/user")) {
      return Response.json({ id: "test-user", app_metadata: { provider: "google" } });
    }
    if (url.includes("html.duckduckgo.com/html/")) {
      return new Response("<html><body>No matching public results</body></html>", {
        headers: { "Content-Type": "text/html; charset=utf-8" }
      });
    }
    throw new Error("Unexpected fetch: " + url);
  };
  try {
    const db = { prepare: () => ({ bind: () => ({ all: async () => ({ results: [] }) }) }) };
    const response = await researchPost({ request: request("/api/research", {
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
      body: JSON.stringify({ query: "a topic without indexed documents" })
    }), env: { SEARCH_DB: db } });
    const data = await response.json();
    assert.equal(response.status, 502);
    assert.equal(data.code, "NO_VERIFIED_SOURCES");
    assert.equal(data.provider, "none");
    assert.match(data.error, /No source pages passed content and date verification/);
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
  assert.equal(detectAgent("صمم برنامج يدير بحث"), "app_builder");
  assert.equal(detectAgent("صمّم برنامجاً لإدارة البحث والأخبار"), "app_builder");
  assert.equal(detectAgent("أنشئ نظاماً يجمع آخر الأخبار ويصنف المصادر"), "app_builder");
  assert.equal(detectAgent("Build a program that searches the web and generates reports"), "app_builder");
  assert.equal(detectAgent("صمّم لي نظام بحث يجمع الأخبار ويصدر تقارير"), "app_builder");
  assert.equal(detectAgent("Build a research tool that searches current news and creates reports"), "app_builder");
  assert.equal(detectAgent("أريد برنامج يبحث في الأخبار ويصنف المصادر"), "app_builder");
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

test("Builder file validation rejects unsafe paths but accepts normal backend and migration paths", () => {
  const result = validateBuilderFiles([
    { path: "index.html", content: "<main>ok</main>" },
    { path: "../private.txt", content: "bad" },
    { path: "/root.txt", content: "bad" },
    { path: ".env.local", content: "SECRET=x" },
    { path: "src\\\\bad.js", content: "bad" },
    { path: "index.html", content: "duplicate" },
    { path: "src/app.js", content: "console.log('ok')" },
    { path: "functions/api/tasks.js", content: "export const tasks = [];" },
    { path: "supabase/migrations/0001_tasks.sql", content: "create table tasks (id text);" },
    { path: "config/secrets.json", content: "{ \"secret\": true }" }
  ]);
  assert.deepEqual(result.files.map((file) => file.path), [
    "index.html", "src/app.js", "functions/api/tasks.js", "supabase/migrations/0001_tasks.sql"
  ]);
  assert.equal(result.rejected, 6);
  assert.equal(result.totalCharacters, result.files.reduce((sum, file) => sum + file.content.length, 0));
  const controlCharacterPath = validateBuilderFiles([{ path: "bad\\u0001name.txt", content: "bad" }]);
  assert.equal(controlCharacterPath.files.length, 0);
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


test("Builder generates, quality-reviews, and returns a saveable website implementation", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    if (String(input).includes("/auth/v1/user")) {
      return Response.json({ id: "builder-test-user", app_metadata: { provider: "google" } });
    }
    throw new Error("Unexpected fetch: " + String(input));
  };

  const calls = [];
  const namespace = (name, result) => ({
    idFromName: (id) => ({ id, name }),
    get: (id) => ({
      fetch: async (_url, init) => {
        calls.push({ name: id.name, payload: JSON.parse(init.body) });
        return Response.json({ agent: id.name, result, status: "completed" });
      }
    })
  });
  const blueprint = {
    project_type: "website", project_summary: "A portfolio website",
    target_users: ["Visitors"], requirements: ["Responsive layout"],
    assumptions: [], stack: { frontend: "HTML, CSS and JavaScript", backend: "", database: "", hosting: "Cloudflare Pages" },
    pages: [{ path: "/", purpose: "Home", sections: ["Hero", "Projects"] }],
    security_requirements: [], risks: [], open_questions: []
  };
  const files = [
    { path: "index.html", language: "html", purpose: "Website entry point", content: "<!doctype html><html><head><title>Portfolio</title></head><body><main><h1>Portfolio</h1></main></body></html>" },
    { path: "styles.css", language: "css", purpose: "Responsive styles", content: "body{font-family:system-ui;margin:0;padding:2rem}" },
    { path: "app.js", language: "javascript", purpose: "Progressive enhancement", content: "document.documentElement.dataset.ready='true';" }
  ];
  try {
    const response = await builderPost({ request: request("/api/build-plan", {
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
      body: JSON.stringify({ prompt: "Create a responsive portfolio website", conversationId: "website-test" })
    }), env: {
      OLLAMA_BASE_URL: "https://ollama.example.test",
      BUILDER_ARCHITECT: namespace("architect", blueprint),
      BUILDER_QUALITY: namespace("quality", { verdict: "pass", score: 96, issues: [], required_fixes: [] }),
      WEBSITE_BUILDER: namespace("website_builder", { summary: "Portfolio generated", files, implementation_steps: [], setup_instructions: [], acceptance_criteria: [], tests: [], security_checks: [], blockers: [] })
    } });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.status, "code_generated");
    assert.equal(data.builder_kind, "website_builder");
    assert.equal(data.code_generation.files.length, 3);
    assert.equal(data.file_validation.accepted, 3);
    assert.equal(data.ready_for_review, true);
    assert.equal(data.files_saved, false);
    assert.equal(data.tests_executed, false);
    assert.equal(data.deployed, false);
    assert.ok(calls.some(call => call.name === "architect"));
    assert.ok(calls.some(call => call.name === "website_builder"));
    assert.ok(calls.filter(call => call.name === "quality").length >= 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Builder routes full-stack application briefs to the App Builder and validates its files", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    if (String(input).includes("/auth/v1/user")) {
      return Response.json({ id: "builder-test-user", app_metadata: { provider: "google" } });
    }
    throw new Error("Unexpected fetch: " + String(input));
  };

  const calls = [];
  const namespace = (name, result) => ({
    idFromName: (id) => ({ id, name }),
    get: (id) => ({
      fetch: async (_url, init) => {
        calls.push({ name: id.name, payload: JSON.parse(init.body) });
        return Response.json({ agent: id.name, result, status: "completed" });
      }
    })
  });
  const blueprint = {
    project_type: "web_application", project_summary: "A task dashboard",
    target_users: ["Team members"], requirements: ["Sign in", "Manage tasks"],
    assumptions: [], stack: { frontend: "HTML, CSS and JavaScript", backend: "Cloudflare Pages Functions", database: "Supabase", hosting: "Cloudflare Pages" },
    pages: [{ path: "/", purpose: "Dashboard", sections: ["Tasks"] }],
    security_requirements: ["Authenticate users", "Enforce ownership on the server"], risks: [], open_questions: []
  };
  const files = [
    { path: "index.html", language: "html", purpose: "Dashboard UI", content: "<!doctype html><html><head><link rel='stylesheet' href='style.css'></head><body><main id='app'>" + "Task dashboard interface ".repeat(20) + "</main><script src='app.js'></script></body></html>" },
    { path: "style.css", language: "css", purpose: "Dashboard styles", content: "body{font-family:system-ui;margin:0} main{padding:1rem} " + "section{display:grid;gap:1rem} ".repeat(8) },
    { path: "app.js", language: "javascript", purpose: "Dashboard interactions", content: "const state={tasks:[]}; function renderTasks(){return state.tasks;} function addTask(task){state.tasks.push(task);return renderTasks();} " + "/* task interaction implementation */ ".repeat(8) },
    { path: "functions/api/tasks.js", language: "javascript", purpose: "Authenticated task API", content: "export async function onRequestGet(){return Response.json({tasks:[]});}" },
    { path: "supabase/migrations/0001_tasks.sql", language: "sql", purpose: "Task schema", content: "create table if not exists public.tasks (id uuid primary key);" }
  ];
  try {
    const response = await builderPost({ request: request("/api/build-plan", {
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
      body: JSON.stringify({ prompt: "Build a SaaS task dashboard with accounts, database, and backend API", conversationId: "app-test" })
    }), env: {
      OLLAMA_BASE_URL: "https://ollama.example.test",
      BUILDER_ARCHITECT: namespace("architect", blueprint),
      BUILDER_QUALITY: namespace("quality", { verdict: "pass", score: 94, issues: [], required_fixes: [] }),
      APP_BUILDER: namespace("app_builder", { summary: "Task dashboard generated", files, implementation_steps: [], setup_instructions: [], acceptance_criteria: [], tests: [], security_checks: [], blockers: [] })
    } });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.builder_kind, "app_builder");
    assert.equal(data.code_generation.builder_agent, "app_builder");
    assert.equal(data.file_validation.accepted, 5);
    assert.equal(data.ready_for_review, true);
    assert.ok(calls.some(call => call.name === "app_builder"));
    assert.equal(calls.some(call => call.name === "website_builder"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
