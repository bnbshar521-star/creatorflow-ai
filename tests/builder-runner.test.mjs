import assert from "node:assert/strict";
import test from "node:test";
import { runBuilderSandbox, validateBuilderRunnerConfig } from "../functions/lib/builder-runner.js";

test("Builder runner fails closed when not configured", async () => {
  const result = await runBuilderSandbox({}, [{ path: "index.html", content: "<h1>test</h1>" }]);
  assert.equal(result.status, "not_configured");
});
test("Builder runner requires HTTPS and a strong token", () => {
  assert.equal(validateBuilderRunnerConfig({ BUILDER_RUNNER_URL: "http://runner.example", BUILDER_RUNNER_TOKEN: "x".repeat(40) }).configured, false);
  assert.equal(validateBuilderRunnerConfig({ BUILDER_RUNNER_URL: "https://runner.example", BUILDER_RUNNER_TOKEN: "short" }).configured, false);
  assert.equal(validateBuilderRunnerConfig({ BUILDER_RUNNER_URL: "https://runner.example", BUILDER_RUNNER_TOKEN: "x".repeat(40) }).configured, true);
});
test("Builder runner rejects empty or oversized file lists", async () => {
  const env = { BUILDER_RUNNER_URL: "https://runner.example", BUILDER_RUNNER_TOKEN: "x".repeat(40) };
  assert.equal((await runBuilderSandbox(env, [])).status, "rejected");
  assert.equal((await runBuilderSandbox(env, Array.from({ length: 21 }, () => ({ path: "x", content: "x" })))).status, "rejected");
});
