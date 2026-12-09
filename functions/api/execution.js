const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";
const APPLICATION_REPOSITORY = "bnbshar521-star/creatorflow-ai";
const MAX_FILES = 20;
const MAX_FILE_CHARS = 30000;
const MAX_TOTAL_CHARS = 120000;

function cors(origin = "") {
  const allowed = origin === ALLOWED_ORIGIN || /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, Idempotency-Key",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  };
}
function json(data, status, origin) {
  return new Response(JSON.stringify(data), { status, headers: cors(origin) });
}
function originAllowed(origin) {
  return !origin || origin === ALLOWED_ORIGIN || /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
}
async function authenticate(request) {
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token || token.length > 8192) return { error: "Sign in with Google first.", status: 401 };
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000)
    });
  } catch { return { error: "Could not verify your sign-in.", status: 503 }; }
  if (!response.ok) return { error: "Your session is invalid or expired.", status: 401 };
  const user = await response.json().catch(() => null);
  const isGoogle = user?.app_metadata?.provider === "google" ||
    (Array.isArray(user?.identities) && user.identities.some(item => item.provider === "google"));
  if (!user?.id || !isGoogle) return { error: "CreatorFlow accepts Google accounts only.", status: 403 };
  return { user };
}
function validPath(path) {
  if (typeof path !== "string" || !path || path.length > 180 || path.startsWith("/") || path.includes("\\") || path.includes("..")) return false;
  const parts = path.split("/");
  if (parts.some(part => !part || part === ".")) return false;
  return !parts.some(part => {
    const name = part.toLowerCase();
    return name === ".env" || name.startsWith(".env.") || name.startsWith("secret.") ||
      name === ".git" || name === "node_modules";
  });
}
async function githubRequest(url, token, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "CreatorFlow-AI",
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(15000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || `GitHub request failed (${response.status}).`);
  return data;
}
async function saveTask(env, taskType, payload, idempotencyKey) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Execution bridge is not configured: SUPABASE_SERVICE_ROLE_KEY is missing.");
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/create_agent_task`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_task_type: taskType, p_payload: payload, p_idempotency_key: idempotencyKey }),
    signal: AbortSignal.timeout(10000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.error || "Could not persist the execution task.");
  return data;
}
async function transitionTask(env, taskId, expected, next, result = null, error = null) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/transition_agent_task`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      p_task_id: taskId, p_expected_status: expected, p_new_status: next,
      p_result: result, p_error_message: error
    }),
    signal: AbortSignal.timeout(10000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.error || "Could not update execution task status.");
  return data;
}
async function commitFiles(env, repo, branch, files, message) {
  const token = env.GITHUB_TOKEN_NEW || env.GITHUB_TOKEN;
  if (!token) throw new Error("Execution bridge is not configured: GITHUB_TOKEN is missing.");
  const base = `https://api.github.com/repos/${repo}`;
  let ref;
  try {
    ref = await githubRequest(`${base}/git/ref/heads/${encodeURIComponent(branch)}`, token);
  } catch (error) {
    if (!/404|not found/i.test(String(error?.message || ""))) throw error;
    const mainRef = await githubRequest(`${base}/git/ref/heads/main`, token);
    await githubRequest(`${base}/git/refs`, token, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: mainRef.object.sha })
    });
    ref = await githubRequest(`${base}/git/ref/heads/${encodeURIComponent(branch)}`, token);
  }
  const parentSha = ref.object?.sha;
  if (!parentSha) throw new Error("Could not resolve the target branch.");
  const parent = await githubRequest(`${base}/git/commits/${parentSha}`, token);
  const treeEntries = [];
  for (const file of files) {
    const blob = await githubRequest(`${base}/git/blobs`, token, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: file.content, encoding: "utf-8" })
    });
    treeEntries.push({ path: file.path, mode: "100644", type: "blob", sha: blob.sha });
  }
  const tree = await githubRequest(`${base}/git/trees`, token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ base_tree: parent.commit.tree.sha, tree: treeEntries })
  });
  const commit = await githubRequest(`${base}/git/commits`, token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, tree: tree.sha, parents: [parentSha] })
  });
  await githubRequest(`${base}/git/refs/heads/${encodeURIComponent(branch)}`, token, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sha: commit.sha, force: false })
  });
  return { repository: repo, branch, commit_sha: commit.sha, commit_url: commit.html_url, files: files.map(file => file.path) };
}
export async function onRequestOptions({ request }) {
  const origin = request.headers.get("Origin") || "";
  return new Response(null, { status: 204, headers: cors(origin) });
}
export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  if (!originAllowed(origin)) return json({ error: "Origin not allowed." }, 403, origin);
  const auth = await authenticate(request);
  if (auth.error) return json({ error: auth.error }, auth.status, origin);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON request." }, 400, origin); }
  const repo = typeof body?.repository === "string" ? body.repository : (env.PROJECTS_GITHUB_REPOSITORY || "");
  const branch = typeof body?.branch === "string" ? body.branch : "";
  const message = typeof body?.message === "string" ? body.message.trim() : "CreatorFlow execution";
  const files = Array.isArray(body?.files) ? body.files : [];
  const idempotencyKey = request.headers.get("Idempotency-Key") || body?.idempotency_key || "";
  if (!env.PROJECTS_GITHUB_REPOSITORY || repo !== env.PROJECTS_GITHUB_REPOSITORY || repo === APPLICATION_REPOSITORY) return json({ error: "Configure a dedicated project repository. The CreatorFlow application repository is never a customer-code destination." }, 403, origin);
  if (!/^generated\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(branch)) return json({ error: "Use an isolated generated/<project-uuid> branch; production branches are not accepted." }, 400, origin);
  if (!message || message.length > 160) return json({ error: "Commit message must contain 1–160 characters." }, 400, origin);
  if (!/^[A-Za-z0-9._:-]{8,200}$/.test(idempotencyKey)) return json({ error: "A valid Idempotency-Key header (8–200 characters) is required." }, 400, origin);
  if (!files.length || files.length > MAX_FILES) return json({ error: `Provide 1–${MAX_FILES} files.` }, 400, origin);
  const seen = new Set();
  let total = 0;
  for (const file of files) {
    if (!validPath(file?.path) || seen.has(file.path) || typeof file.content !== "string" || !file.content.length || file.content.length > MAX_FILE_CHARS) {
      return json({ error: "Files failed path, duplicate, or size validation." }, 400, origin);
    }
    seen.add(file.path);
    total += file.content.length;
  }
  if (total > MAX_TOTAL_CHARS) return json({ error: "Combined file content exceeds the 120,000-character limit." }, 413, origin);
  if (!env.SUPABASE_SERVICE_ROLE_KEY || !(env.GITHUB_TOKEN_NEW || env.GITHUB_TOKEN)) {
    return json({ error: "Execution bridge secrets are not configured. Add SUPABASE_SERVICE_ROLE_KEY and GITHUB_TOKEN_NEW (or GITHUB_TOKEN) as encrypted Cloudflare Pages secrets." }, 503, origin);
  }
  const projectFiles = files.map(file => ({ ...file, path: `projects/${auth.user.id}/${file.path}` }));
  const payload = { user_id: auth.user.id, repository: repo, branch, message, files: projectFiles };
  let task;
  try { task = await saveTask(env, "github_commit", payload, idempotencyKey); }
  catch (error) { return json({ error: String(error.message || "Could not create task.").slice(0, 300) }, 503, origin); }
  const taskId = task?.id;
  if (!taskId) return json({ error: "Task persistence returned no task id." }, 502, origin);
  try {
    await transitionTask(env, taskId, "pending", "running");
    const result = await commitFiles(env, repo, branch, projectFiles, message);
    await transitionTask(env, taskId, "running", "completed", result);
    return json({ task_id: taskId, status: "completed", result }, 200, origin);
  } catch (error) {
    try { await transitionTask(env, taskId, "running", "failed", null, String(error.message || "GitHub execution failed.").slice(0, 4000)); } catch {}
    return json({ task_id: taskId, status: "failed", error: String(error.message || "GitHub execution failed.").slice(0, 300) }, 502, origin);
  }
}
