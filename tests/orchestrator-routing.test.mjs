import assert from "node:assert/strict";
import test from "node:test";
import { detectAgent, detectCollaboratingAgents } from "../functions/api/chat.js";

test("video plus narration routes to video and delegates audio", () => {
  const request = "Create a video storyboard with English voiceover";
  const primary = detectAgent(request);
  assert.equal(primary, "video");
  assert.deepEqual(detectCollaboratingAgents(request, primary), ["audio"]);
});

test("website plus UX design uses the design collaborator", () => {
  const request = "Build a website with a complete UX design system";
  const primary = detectAgent(request);
  assert.equal(primary, "website_builder");
  assert.deepEqual(detectCollaboratingAgents(request, primary), ["design"]);
});

test("file analysis plus charts uses the data analyst collaborator", () => {
  const request = "Analyze this CSV dataset and create charts";
  const primary = detectAgent(request);
  assert.equal(primary, "file_analysis");
  assert.deepEqual(detectCollaboratingAgents(request, primary), ["data_analysis"]);
});

test("simple requests do not trigger extra specialists", () => {
  assert.deepEqual(detectCollaboratingAgents("Build a simple portfolio website", "website_builder"), []);
});

test("collaboration remains bounded", () => {
  assert.ok(detectCollaboratingAgents("Create a video with voiceover and analyze the dataset", "video").length <= 2);
});
