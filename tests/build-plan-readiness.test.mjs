import assert from "node:assert/strict";
import test from "node:test";
import { inspectBuilderOutput } from "../functions/api/build-plan.js";

test("Builder recognizes a static website entry point", () => {
  const result = inspectBuilderOutput([{ path: "index.html", content: "<h1>Hello</h1>" }], "website_builder");
  assert.equal(result.entrypoint_present, true);
});

test("Builder recognizes an app manifest with a source entry", () => {
  const result = inspectBuilderOutput([
    { path: "package.json", content: "{}" },
    { path: "src/main.tsx", content: "export {}" },
    { path: "tests/app.test.ts", content: "test" }
  ], "app_builder");
  assert.equal(result.entrypoint_present, true);
  assert.equal(result.package_manifest_present, true);
  assert.equal(result.test_artifacts_present, true);
});

test("Builder does not mark an output without an entry point as ready", () => {
  const result = inspectBuilderOutput([{ path: "README.md", content: "A plan only" }], "app_builder");
  assert.equal(result.entrypoint_present, false);
  assert.ok(result.warnings.some(item => item.includes("entry point")));
});
