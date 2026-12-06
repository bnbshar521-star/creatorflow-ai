import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";

const source = await readFile(new URL("../video-renderer.js", import.meta.url), "utf8");
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox, { filename: "video-renderer.js" });
const validatePlan = sandbox.window.CreatorFlowVideoRenderer.validatePlan;

test("video renderer accepts a valid storyboard and calculates duration", () => {
  const result = validatePlan({ title: "Demo", scenes: [
    { duration_seconds: 5, on_screen_text: "Opening", dialogue_or_voiceover: "Welcome to the video." },
    { duration_seconds: 7, visuals: "A calm city skyline" }
  ] });
  assert.equal(result.total, 12);
  assert.equal(result.scenes.length, 2);
  assert.equal(result.scenes[0].title, "Opening");
  assert.equal(result.scenes[0].voice, "Welcome to the video.");
});

test("video renderer rejects empty storyboards and more than 24 scenes", () => {
  assert.throws(() => validatePlan({ scenes: [] }), /1–24 scenes/);
  assert.throws(() => validatePlan({ scenes: Array.from({ length: 25 }, () => ({ duration_seconds: 1 })) }), /1–24 scenes/);
});

test("video renderer rejects invalid scene durations", () => {
  assert.throws(() => validatePlan({ scenes: [{ duration_seconds: 0 }] }), /Invalid duration/);
  assert.throws(() => validatePlan({ scenes: [{ duration_seconds: 181 }] }), /Invalid duration/);
});

test("browser video export enforces its three-minute limit", () => {
  assert.throws(() => validatePlan({ scenes: [{ duration_seconds: 120 }, { duration_seconds: 61 }] }), /3 minutes/);
});
