import assert from "node:assert/strict";
import test from "node:test";

import { onRequestPost as chatPost, onRequestOptions as chatOptions, detectAgent } from "../functions/api/chat.js";
import { onRequestPost as builderPost, onRequestOptions as builderOptions } from "../functions/api/build-plan.js";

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
