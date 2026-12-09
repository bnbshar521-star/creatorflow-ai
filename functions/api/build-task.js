const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";

function headers(origin = "") {
  const allowed = origin === ALLOWED_ORIGIN || /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGIN,
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json; charset=utf-8"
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
  if (!token || token.length > 8192) return { response: reply({ error: "Sign in with Google to use the Builder.", code: "AUTH_REQUIRED" }, 401, origin) };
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
function taskStub(env, userId, taskId) {
  if (!env.BUILD_TASKS) throw new Error("Background Builder task binding is not configured.");
  return env.BUILD_TASKS.get(env.BUILD_TASKS.idFromName(`${userId}:${taskId}`));
}

export async function onRequestOptions({ request }) {
  const origin = request.headers.get("Origin") || "";
  return new Response(null, { status: 204, headers: headers(origin) });
}

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  if (!allowedOrigin(origin)) return reply({ error: "Origin not allowed." }, 403, origin);
  const auth = await googleUser(request, origin);
  if (auth.response) return auth.response;
  let body;
  try { body = await request.json(); } catch { return reply({ error: "Invalid JSON request." }, 400, origin); }
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt || prompt.length > 12000) return reply({ error: "Describe the project in 1–12,000 characters." }, 400, origin);
  const taskId = crypto.randomUUID();
  try {
    const stub = taskStub(env, auth.user.id, taskId);
    const response = await stub.fetch("https://builder-task.internal/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        taskId,
        userId: auth.user.id,
        prompt,
        projectId: typeof body.projectId === "string" ? body.projectId.slice(0, 80) : "",
        projectName: typeof body.projectName === "string" ? body.projectName.slice(0, 60) : "",
        projectContext: typeof body.projectContext === "string" ? body.projectContext.slice(0, 3000) : "",
        existingFiles: Array.isArray(body.existingFiles) ? body.existingFiles.slice(0, 20).filter(file =>
          typeof file?.path === "string" && file.path.length <= 180 &&
          !file.path.startsWith("/") && !file.path.includes("\\") &&
          !file.path.split("/").some(part => !part || part === "." || part === "..") &&
          typeof file.content === "string" && file.content.length <= 30000
        ) : [],
        recentHistory: Array.isArray(body.recentHistory) ? body.recentHistory.slice(-4) : []
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return reply({ error: data.error || "Could not start the background Builder task." }, response.status, origin);
    return reply({ task_id: taskId, status: data.task?.status || "queued", stage: data.task?.stage || "queued" }, 202, origin);
  } catch (error) {
    return reply({ error: "Could not start the background Builder task.", detail: String(error?.message || "").slice(0, 250) }, 503, origin);
  }
}

export async function onRequestGet({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  if (!allowedOrigin(origin)) return reply({ error: "Origin not allowed." }, 403, origin);
  const auth = await googleUser(request, origin);
  if (auth.response) return auth.response;
  const taskId = new URL(request.url).searchParams.get("task_id") || "";
  if (!/^[0-9a-f-]{36}$/i.test(taskId)) return reply({ error: "Invalid Builder task id." }, 400, origin);
  try {
    const stub = taskStub(env, auth.user.id, taskId);
    const response = await stub.fetch("https://builder-task.internal/status");
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.task || data.task.userId !== auth.user.id || data.task.taskId !== taskId) {
      return reply({ error: "Builder task not found." }, 404, origin);
    }
    const task = data.task;
    return reply({
      task_id: task.taskId,
      status: task.status,
      stage: task.stage,
      progress: task.progress,
      error: task.error || null,
      result: task.result || null,
      updated_at: task.updatedAt
    }, 200, origin);
  } catch (error) {
    return reply({ error: "Could not read Builder task status.", detail: String(error?.message || "").slice(0, 250) }, 503, origin);
  }
}
