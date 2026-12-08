const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";
const GITHUB_API = "https://api.github.com";
const MAX_FILES = 20;
const MAX_FILE_CHARS = 30000;
const MAX_TOTAL_CHARS = 120000;
const MAX_PROJECTS_PER_USER = 50;

function headers(origin = "") {
  const allowed = origin === ALLOWED_ORIGIN || /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGIN,
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  };
}
function reply(data, status = 200, origin = "") {
  return new Response(JSON.stringify(data), { status, headers: headers(origin) });
}
function allowedOrigin(origin) {
  return !origin || origin === ALLOWED_ORIGIN || /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
}
async function googleUser(request, origin) {
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token || token.length > 8192) return { response: reply({ error: "Sign in with Google to manage projects.", code: "AUTH_REQUIRED" }, 401, origin) };
  let authResponse;
  try {
    authResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` }
    });
  } catch {
    return { response: reply({ error: "Could not verify your sign-in.", code: "AUTH_VERIFY_FAILED" }, 503, origin) };
  }
  if (!authResponse.ok) return { response: reply({ error: "Your session is invalid or expired. Please sign in again.", code: "AUTH_INVALID" }, 401, origin) };
  const user = await authResponse.json().catch(() => null);
  const isGoogle = user?.app_metadata?.provider === "google" ||
    (Array.isArray(user?.identities) && user.identities.some(identity => identity.provider === "google"));
  if (!user?.id || !isGoogle) return { response: reply({ error: "CreatorFlow accepts Google accounts only.", code: "GOOGLE_ONLY" }, 403, origin) };
  return { user };
}
function config(env) {
  const repository = String(env.PROJECTS_GITHUB_REPOSITORY || "");
  if (!/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(repository) ||
      repository.toLowerCase() === "bnbshar521-star/creatorflow-ai" ||
      !env.GITHUB_TOKEN || String(env.GITHUB_TOKEN).length < 20) {
    return null;
  }
  return { repository, token: env.GITHUB_TOKEN };
}
function validateFiles(rawFiles) {
  if (!Array.isArray(rawFiles) || rawFiles.length < 1 || rawFiles.length > MAX_FILES) {
    return { error: `Provide between 1 and ${MAX_FILES} project files.` };
  }
  const seen = new Set();
  const files = [];
  let total = 0;
  for (const item of rawFiles) {
    const path = typeof item?.path === "string" ? item.path.trim() : "";
    const content = typeof item?.content === "string" ? item.content : "";
    const parts = path.split("/");
    const base = parts.at(-1) || "";
    if (!path || path.length > 180 || path.startsWith("/") || path.includes("\\") ||
        /[\u0000-\u001f]/.test(path) || parts.some(p => !p || p === "." || p === "..") ||
        parts.some(p => p.toLowerCase() === ".git") || /^\.env(?:\.|$)/i.test(base) ||
        /(^|[._-])(secret|secrets|credential|credentials|private[-_]?key)([._-]|$)/i.test(base) ||
        /^(id_rsa|id_ed25519|.*\.pem|.*\.key)$/i.test(base) ||
        !content || content.length > MAX_FILE_CHARS || seen.has(path)) {
      return { error: `Rejected unsafe or invalid project file: ${path.slice(0, 100)}` };
    }
    seen.add(path);
    total += content.length;
    if (total > MAX_TOTAL_CHARS) return { error: "Project files exceed the 120,000 character limit." };
    files.push({ path, content, language: String(item?.language || "").slice(0, 40), purpose: String(item?.purpose || "").slice(0, 300) });
  }
  return { files, total };
}
async function githubRequest(cfg, path, options = {}) {
  const response = await fetch(`${GITHUB_API}${path}`, {
    ...options,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${cfg.token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(response.status === 404 ? "Project not found." :
      response.status === 409 ? "A save conflict occurred. Please retry." :
      response.status === 401 || response.status === 403 ? "GitHub access is not configured correctly." :
      "GitHub project storage is temporarily unavailable.");
    error.status = response.status;
    throw error;
  }
  return data;
}
function decodeContent(encoded) {
  const binary = atob(String(encoded || "").replace(/\n/g, ""));
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
function encodeContent(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
function projectPath(userId, projectId) {
  return `users/${userId}/${projectId}.json`;
}
async function onGet(request, env, user, origin) {
  const cfg = config(env);
  if (!cfg) return reply({ error: "Project repository is not configured yet.", code: "PROJECT_STORAGE_NOT_CONFIGURED" }, 503, origin);
  const url = new URL(request.url);
  const projectId = url.searchParams.get("project_id") || "";
  const directory = `users/${user.id}`;
  try {
    if (projectId) {
      if (!/^[0-9a-f-]{36}$/i.test(projectId)) return reply({ error: "Invalid project id." }, 400, origin);
      const item = await githubRequest(cfg, `/repos/${cfg.repository}/contents/${projectPath(user.id, projectId)}`);
      if (Array.isArray(item) || !item.content) return reply({ error: "Project not found." }, 404, origin);
      let project;
      try { project = JSON.parse(decodeContent(item.content)); } catch { return reply({ error: "Stored project is invalid." }, 500, origin); }
      return reply({ project, saved_at: project.updated_at || null }, 200, origin);
    }
    let entries;
    try {
      entries = await githubRequest(cfg, `/repos/${cfg.repository}/contents/${directory}`);
    } catch (error) {
      if (error.status === 404) return reply({ projects: [] }, 200, origin);
      throw error;
    }
    if (!Array.isArray(entries)) return reply({ projects: [] }, 200, origin);
    const manifests = entries.filter(item => item.type === "file" && /^[0-9a-f-]{36}\.json$/i.test(item.name)).slice(0, MAX_PROJECTS_PER_USER);
    const projects = await Promise.all(manifests.map(async item => {
      try {
        const doc = await githubRequest(cfg, `/repos/${cfg.repository}/contents/${directory}/${item.name}`);
        const project = JSON.parse(decodeContent(doc.content));
        return { id: project.id, name: project.name, updated_at: project.updated_at || null, file_count: Array.isArray(project.files) ? project.files.length : 0 };
      } catch { return null; }
    }));
    return reply({ projects: projects.filter(Boolean) }, 200, origin);
  } catch (error) {
    return reply({ error: error.message || "Could not read projects." }, error.status === 404 ? 404 : 502, origin);
  }
}
async function onPost(request, env, user, origin) {
  const cfg = config(env);
  if (!cfg) return reply({ error: "Project repository is not configured yet.", code: "PROJECT_STORAGE_NOT_CONFIGURED" }, 503, origin);
  let body;
  try { body = await request.json(); } catch { return reply({ error: "Invalid JSON request." }, 400, origin); }
  const id = typeof body?.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : crypto.randomUUID();
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 120) : "";
  if (!name) return reply({ error: "Project name is required." }, 400, origin);
  const checked = validateFiles(body.files);
  if (checked.error) return reply({ error: checked.error }, 400, origin);
  const path = projectPath(user.id, id);
  const now = new Date().toISOString();
  const manifest = {
    schema_version: 1,
    id,
    name,
    owner_id: user.id,
    created_at: typeof body.created_at === "string" ? body.created_at.slice(0, 40) : now,
    updated_at: now,
    files: checked.files
  };
  try {
    let sha;
    try {
      const current = await githubRequest(cfg, `/repos/${cfg.repository}/contents/${path}`);
      sha = current.sha;
    } catch (error) {
      if (error.status !== 404) throw error;
    }
    const saved = await githubRequest(cfg, `/repos/${cfg.repository}/contents/${path}`, {
      method: "PUT",
      body: JSON.stringify({
        message: `Save CreatorFlow project: ${id}`,
        content: encodeContent(JSON.stringify(manifest)),
        ...(sha ? { sha } : {})
      })
    });
    return reply({ saved: true, project_id: id, path, commit_sha: saved.commit?.sha || null, updated_at: now }, 200, origin);
  } catch (error) {
    return reply({ error: error.message || "Could not save project." }, error.status === 409 ? 409 : 502, origin);
  }
}
export async function onRequestOptions({ request }) {
  const origin = request.headers.get("Origin") || "";
  return new Response(null, { status: 204, headers: headers(origin) });
}
export async function onRequestGet({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  if (!allowedOrigin(origin)) return reply({ error: "Origin not allowed." }, 403, origin);
  const auth = await googleUser(request, origin);
  if (auth.response) return auth.response;
  return onGet(request, env, auth.user, origin);
}
export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  if (!allowedOrigin(origin)) return reply({ error: "Origin not allowed." }, 403, origin);
  const auth = await googleUser(request, origin);
  if (auth.response) return auth.response;
  return onPost(request, env, auth.user, origin);
}
