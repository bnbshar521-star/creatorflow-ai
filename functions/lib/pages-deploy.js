const API_BASE = "https://api.cloudflare.com/client/v4";\nconst DEFAULT_ACCOUNT_ID = "59a5a1c21b4e3f8cc9dfffa593607d81";

function pagesConfig(env) {
  const accountId = String(env.CLOUDFLARE_ACCOUNT_ID || DEFAULT_ACCOUNT_ID).trim();
  const apiToken = String(env.CLOUDFLARE_API_TOKEN || "").trim();
  if (!/^[a-f0-9]{32}$/i.test(accountId) || apiToken.length < 20) {
    const error = new Error("Independent website deployment is not configured. Add CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.");
    error.code = "CLOUDFLARE_PAGES_NOT_CONFIGURED";
    throw error;
  }
  return { accountId, apiToken };
}

async function parseResponse(response, label) {
  const raw = await response.text().catch(() => "");
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch {}
  if (!response.ok || data.success === false) {
    const detail = Array.isArray(data.errors) ? data.errors.map(item => item.message).filter(Boolean).join("; ") : "";
    const error = new Error((detail || data.message || label || "Cloudflare Pages request failed.").slice(0, 500));
    error.status = response.status;
    error.code = "CLOUDFLARE_PAGES_REQUEST_FAILED";
    throw error;
  }
  return data.result ?? data;
}

async function apiRequest(env, path, options = {}) {
  const { accountId, apiToken } = pagesConfig(env);
  const response = await fetch(API_BASE + "/accounts/" + accountId + "/pages" + path, {
    method: options.method || "GET",
    headers: {
      Authorization: "Bearer " + apiToken,
      Accept: "application/json",
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" })
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    signal: AbortSignal.timeout(20000)
  });
  return parseResponse(response, "Cloudflare Pages API request failed.");
}

async function assetRequest(jwt, path, body) {
  const response = await fetch(API_BASE + path, {
    method: "POST",
    headers: { Authorization: "Bearer " + jwt, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000)
  });
  return parseResponse(response, "Cloudflare Pages asset upload failed.");
}

function mimeForPath(path) {
  const extension = String(path).split(".").pop().toLowerCase();
  return ({
    html: "text/html; charset=utf-8",
    htm: "text/html; charset=utf-8",
    css: "text/css; charset=utf-8",
    js: "text/javascript; charset=utf-8",
    json: "application/json; charset=utf-8",
    svg: "image/svg+xml",
    txt: "text/plain; charset=utf-8",
    xml: "application/xml; charset=utf-8",
    md: "text/markdown; charset=utf-8",
    webmanifest: "application/manifest+json"
  })[extension] || "application/octet-stream";
}

function toBase64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

async function hashFile(content) {
  const bytes = new TextEncoder().encode(String(content));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return { bytes, hash };
}

async function ensureProject(env, projectName) {
  try {
    return await apiRequest(env, "/projects/" + encodeURIComponent(projectName));
  } catch (error) {
    if (error.status !== 404) throw error;
  }
  try {
    return await apiRequest(env, "/projects", {
      method: "POST",
      body: { name: projectName, production_branch: "main" }
    });
  } catch (error) {
    try { return await apiRequest(env, "/projects/" + encodeURIComponent(projectName)); }
    catch { throw error; }
  }
}

export async function deployStaticProject(env, projectName, files) {
  if (!/^[a-z0-9][a-z0-9-]{2,60}$/.test(projectName)) throw new Error("Invalid Pages project name.");
  if (!Array.isArray(files) || !files.length || files.length > 20) throw new Error("The static project must contain 1–20 files.");

  const project = await ensureProject(env, projectName);
  const uploadTokenResult = await apiRequest(env, "/projects/" + encodeURIComponent(projectName) + "/upload-token");
  const jwt = uploadTokenResult?.jwt;
  if (typeof jwt !== "string" || jwt.length < 20) throw new Error("Cloudflare did not return a valid Pages upload token.");

  const prepared = await Promise.all(files.map(async file => {
    const path = String(file.path || "");
    if (!path || path.startsWith("/") || path.split("/").some(part => !part || part === "." || part === "..")) {
      throw new Error("A project file has an unsafe deployment path.");
    }
    const { bytes, hash } = await hashFile(file.content);
    return { path, bytes, hash, contentType: mimeForPath(path) };
  }));
  const manifest = Object.fromEntries(prepared.map(file => [file.path, file.hash]));
  const missing = await assetRequest(jwt, "/pages/assets/check-missing", {
    hashes: [...new Set(prepared.map(file => file.hash))]
  });
  const missingHashes = new Set(Array.isArray(missing) ? missing : []);
  const uploadsByHash = new Map();
  for (const file of prepared) if (missingHashes.has(file.hash) && !uploadsByHash.has(file.hash)) uploadsByHash.set(file.hash, file);
  const uploads = [...uploadsByHash.values()];
  if (uploads.length) {
    await assetRequest(jwt, "/pages/assets/upload", uploads.map(file => ({
      base64: true,
      key: file.hash,
      metadata: { contentType: file.contentType },
      value: toBase64(file.bytes)
    })));
  }

  const form = new FormData();
  form.append("manifest", JSON.stringify(manifest));
  form.append("commit_message", "Published by CreatorFlow AI");
  const { accountId, apiToken } = pagesConfig(env);
  const deploymentResponse = await fetch(
    API_BASE + "/accounts/" + accountId + "/pages/projects/" + encodeURIComponent(projectName) + "/deployments",
    {
      method: "POST",
      headers: { Authorization: "Bearer " + apiToken, Accept: "application/json" },
      body: form,
      signal: AbortSignal.timeout(30000)
    }
  );
  let deployment = await parseResponse(deploymentResponse, "Cloudflare Pages deployment could not be created.");
  if (!deployment?.id) throw new Error("Cloudflare did not return a deployment ID.");

  for (let attempt = 0; attempt < 4 && !["success", "failure", "canceled"].includes(deployment.latest_stage?.status); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 700));
    try {
      deployment = await apiRequest(env,
        "/projects/" + encodeURIComponent(projectName) + "/deployments/" + encodeURIComponent(deployment.id));
    } catch {
      break;
    }
  }
  const deploymentStatus = deployment.latest_stage?.status || "queued";
  if (deploymentStatus === "failure" || deploymentStatus === "canceled") {
    throw new Error("Cloudflare Pages deployment ended with status: " + deploymentStatus + ".");
  }
  const subdomain = String(project?.subdomain || (projectName + ".pages.dev")).replace(/^https?:\/\//i, "");
  return {
    project_name: projectName,
    deployment_id: deployment.id,
    deployment_status: deploymentStatus,
    pages_url: "https://" + subdomain,
    deployment_url: deployment.url || null
  };
}

export async function deletePagesProject(env, projectName) {
  if (!/^cf-[a-f0-9]{8}-[a-f0-9]{8}$/.test(projectName)) {
    throw new Error("Refusing to delete a Pages project not created by CreatorFlow.");
  }
  return apiRequest(env, "/projects/" + encodeURIComponent(projectName), { method: "DELETE" });
}

export function pagesDeploymentConfigured(env = {}) {
  return /^[a-f0-9]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID || "")) &&
    typeof env.CLOUDFLARE_API_TOKEN === "string" && env.CLOUDFLARE_API_TOKEN.length >= 20;
}
