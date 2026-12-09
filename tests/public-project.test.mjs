import test from "node:test";
import assert from "node:assert/strict";
import { checkPublicProjectFiles } from "../functions/lib/public-project.js";\nimport { onRequestGet as servePublicProjectRoute } from "../functions/p/[slug].js";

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

test("serves a clean public project URL through the secure preview shell", async () => {
  const slug = "a12b3456-7890-4abc-8def-1234567890ab";
  let requestedAsset = "";
  const response = await servePublicProjectRoute({
    request: new Request("https://creatorflow-ai-at6.pages.dev/p/" + slug + "?file=about.html"),
    env: {
      ASSETS: {
        fetch: async request => {
          requestedAsset = new URL(request.url).pathname;
          return new Response("<!doctype html><title>Preview</title>", {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" }
          });
        }
      }
    }
  });
  assert.equal(response.status, 200);
  assert.equal(requestedAsset, "/public-preview.html");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  assert.match(response.headers.get("Content-Security-Policy") || "", /frame-ancestors 'none'/);
  assert.match(await response.text(), /Preview/);
});

test("rejects malformed public project slugs before serving the preview shell", async () => {
  let fetched = false;
  const response = await servePublicProjectRoute({
    request: new Request("https://creatorflow-ai-at6.pages.dev/p/not-a-project"),
    env: { ASSETS: { fetch: async () => { fetched = true; return new Response("unexpected"); } } }
  });
  assert.equal(response.status, 404);
  assert.equal(fetched, false);
});
