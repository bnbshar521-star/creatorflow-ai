import test from "node:test";
import assert from "node:assert/strict";
import { checkPublicProjectFiles } from "../functions/lib/public-project.js";

const validSite = [
  { path: "index.html", content: '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><h1>مرحبا</h1><script src="app.js"></script></body></html>' },
  { path: "style.css", content: "body{font-family:sans-serif}" },
  { path: "app.js", content: "document.body.dataset.ready='true';" }
];

test("allows a complete static website for public publishing", () => {
  const result = checkPublicProjectFiles(validSite);
  assert.equal(result.passed, true);
  assert.deepEqual(result.errors, []);
});

test("rejects a project with backend functions that are not deployed by the static publisher", () => {
  const result = checkPublicProjectFiles([...validSite, { path: "functions/api/orders.js", content: "export async function onRequestGet(){return new Response('ok')}" }]);
  assert.equal(result.passed, false);
  assert.match(result.errors.join(" "), /backend or deployment files/i);
});

test("rejects package projects that need a build runtime", () => {
  const result = checkPublicProjectFiles([...validSite, { path: "package.json", content: '{"scripts":{"build":"vite build"}}' }]);
  assert.equal(result.passed, false);
  assert.match(result.errors.join(" "), /requires a package build/i);
});

test("rejects module-based frontend files without a build step", () => {
  const result = checkPublicProjectFiles([...validSite, { path: "module.js", content: "export const value = 1;" }]);
  assert.equal(result.passed, false);
  assert.match(result.errors.join(" "), /ES module imports or exports/i);
});