import test from "node:test";
import assert from "node:assert/strict";
import { deployStaticProject, deletePagesProject, pagesDeploymentConfigured } from "../functions/lib/pages-deploy.js";

const originalFetch = globalThis.fetch;
async function withFetchMock(mock, run) {
  globalThis.fetch = mock;
  try { return await run(); }
  finally { globalThis.fetch = originalFetch; }
}

test("Pages deployment requires an encrypted API token", () => {
  assert.equal(pagesDeploymentConfigured({ CLOUDFLARE_API_TOKEN: "long-enough-token-value" }), true);
  assert.equal(pagesDeploymentConfigured({ CLOUDFLARE_API_TOKEN: "short", CLOUDFLARE_ACCOUNT_ID: "a".repeat(32) }), false);
  assert.equal(pagesDeploymentConfigured({ CLOUDFLARE_API_TOKEN: "long-enough-token-value", CLOUDFLARE_ACCOUNT_ID: "wrong" }), false);
});

test("direct upload creates a dedicated Pages project, uploads missing assets, and deploys a manifest", async () => {
  const calls = [];
  const mock = async (input, init = {}) => {
    const url = new URL(String(input));
    calls.push({ url: url.pathname, method: init.method || "GET", body: init.body });
    if (url.pathname.endsWith("/pages/projects/cf-12345678-abcdef12") && (init.method || "GET") === "GET") {
      return new Response(JSON.stringify({ success: false, errors: [{ message: "not found" }] }), { status: 404 });
    }
    if (url.pathname.endsWith("/pages/projects") && init.method === "POST") {
      return new Response(JSON.stringify({ success: true, result: { name: "cf-12345678-abcdef12", subdomain: "cf-12345678-abcdef12.pages.dev" } }), { status: 200 });
    }
    if (url.pathname.endsWith("/upload-token")) {
      return new Response(JSON.stringify({ success: true, result: { jwt: "short-lived-pages-upload-jwt" } }), { status: 200 });
    }
    if (url.pathname.endsWith("/pages/assets/check-missing")) {
      const body = JSON.parse(init.body);
      assert.equal(body.hashes.length, 2);
      return new Response(JSON.stringify({ success: true, result: body.hashes }), { status: 200 });
    }
    if (url.pathname.endsWith("/pages/assets/upload")) {
      const body = JSON.parse(init.body);
      assert.equal(body.length, 2);
      assert.equal(body[0].base64, true);
      assert.ok(body[0].metadata.contentType);
      assert.ok(body[0].value.length > 0);
      return new Response(JSON.stringify({ success: true, result: null }), { status: 200 });
    }
    if (url.pathname.endsWith("/pages/projects/cf-12345678-abcdef12/deployments")) {
      assert.ok(init.body instanceof FormData);
      const manifest = JSON.parse(init.body.get("manifest"));
      assert.deepEqual(Object.keys(manifest).sort(), ["index.html", "style.css"]);
      return new Response(JSON.stringify({ success: true, result: {
        id: "deployment-123",
        url: "https://deployment-123.cf-12345678-abcdef12.pages.dev",
        latest_stage: { status: "success" }
      } }), { status: 200 });
    }
    throw new Error("Unexpected mocked URL: " + url.pathname);
  };
  await withFetchMock(mock, async () => {
    const result = await deployStaticProject({
      CLOUDFLARE_API_TOKEN: "a-cloudflare-pages-api-token-that-is-long-enough",
      CLOUDFLARE_ACCOUNT_ID: "a".repeat(32)
    }, "cf-12345678-abcdef12", [
      { path: "index.html", content: "<h1>Hello</h1>" },
      { path: "style.css", content: "body{color:#fff}" }
    ]);
    assert.equal(result.project_name, "cf-12345678-abcdef12");
    assert.equal(result.pages_url, "https://cf-12345678-abcdef12.pages.dev");
    assert.equal(result.deployment_id, "deployment-123");
    assert.equal(result.deployment_status, "success");
    assert.ok(calls.some(call => call.url.endsWith("/pages/assets/upload")));
  });
});

test("deployment returns queued status without falsely claiming success", async () => {
  const mock = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/pages/projects/cf-12345678-abcdef12") && (init.method || "GET") === "GET") {
      return new Response(JSON.stringify({ success: true, result: { name: "cf-12345678-abcdef12", subdomain: "cf-12345678-abcdef12.pages.dev" } }));
    }
    if (url.pathname.endsWith("/upload-token")) {
      return new Response(JSON.stringify({ success: true, result: { jwt: "short-lived-pages-upload-jwt" } }));
    }
    if (url.pathname.endsWith("/pages/assets/check-missing")) {
      return new Response(JSON.stringify({ success: true, result: [] }));
    }
    if (url.pathname.endsWith("/deployments") && init.method === "POST") {
      return new Response(JSON.stringify({ success: true, result: { id: "deployment-pending", latest_stage: { status: "queued" } } }));
    }
    if (url.pathname.endsWith("/deployments/deployment-pending")) {
      return new Response(JSON.stringify({ success: true, result: { id: "deployment-pending", latest_stage: { status: "queued" } } }));
    }
    throw new Error("Unexpected mocked URL: " + url.pathname);
  };
  await withFetchMock(mock, async () => {
    const result = await deployStaticProject({
      CLOUDFLARE_API_TOKEN: "a-cloudflare-pages-api-token-that-is-long-enough",
      CLOUDFLARE_ACCOUNT_ID: "a".repeat(32)
    }, "cf-12345678-abcdef12", [{ path: "index.html", content: "<h1>Pending</h1>" }]);
    assert.equal(result.deployment_status, "queued");
    assert.equal(result.deployment_id, "deployment-pending");
  });
});

test("unpublish deletes only CreatorFlow-named Pages projects", async () => {
  let called = false;
  const mock = async (input, init = {}) => {
    called = true;
    assert.equal(new URL(String(input)).pathname, "/client/v4/accounts/" + "a".repeat(32) + "/pages/projects/cf-12345678-abcdef12");
    assert.equal(init.method, "DELETE");
    return new Response(JSON.stringify({ success: true, result: null }), { status: 200 });
  };
  await withFetchMock(mock, async () => {
    await deletePagesProject({
      CLOUDFLARE_API_TOKEN: "a-cloudflare-pages-api-token-that-is-long-enough",
      CLOUDFLARE_ACCOUNT_ID: "a".repeat(32)
    }, "cf-12345678-abcdef12");
  });
  assert.equal(called, true);
  await assert.rejects(() => deletePagesProject({}, "unrelated-site"));
});
