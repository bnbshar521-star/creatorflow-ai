import test from "node:test";
import assert from "node:assert/strict";
import { detectBuilderKind, validateBuilderFiles } from "../functions/api/build-plan.js";

test("routes Arabic website requests to the Website Builder", () => {
  assert.equal(detectBuilderKind("ابني موقع تعريفي لشركتي"), "website_builder");
});

test("routes Arabic apps and software requests to the App Builder", () => {
  assert.equal(detectBuilderKind("بدي تطبيق لإدارة المهام"), "app_builder");
  assert.equal(detectBuilderKind("أنشئ برنامج لإدارة المخزون"), "app_builder");
  assert.equal(detectBuilderKind("Create a SaaS dashboard"), "app_builder");
});

test("uses the project type when the prompt is ambiguous", () => {
  assert.equal(detectBuilderKind("Build my idea", "web_application"), "app_builder");
});

test("accepts valid project files and rejects unsafe or duplicate paths", () => {
  const result = validateBuilderFiles([
    { path: "index.html", content: "<main>Hello</main>" },
    { path: "../private.txt", content: "no" },
    { path: ".env", content: "secret" },
    { path: "index.html", content: "duplicate" }
  ]);
  assert.deepEqual(result.files.map(file => file.path), ["index.html"]);
  assert.equal(result.rejected, 3);
});

test("rejects a project whose accepted files exceed the aggregate limit", () => {
  const result = validateBuilderFiles(
    ["a", "b", "c", "d", "e"].map((name) => ({
      path: name + ".txt",
      content: name.repeat(30000)
    }))
  );
  assert.equal(result.files.length, 0);
  assert.equal(result.rejected, 5);
});
