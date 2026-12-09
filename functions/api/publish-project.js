import { checkPublicProjectFiles } from "../lib/public-project.js";

const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function headers(origin = "") {
  const allowed = origin === ALLOWED_ORIGIN || /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  };
}
function reply(data, status = 200, origin = "") {
  return new Response(JSON.stringify(data), { status, headers: headers(origin) });
}
function originAllowed(origin) {
  return !origin || origin === ALLOWED_ORIGIN || /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
}
async function googleUser(request) {
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token || token.length > 8192) return { error: "Sign in with Google first.", status: 401 };
  let response;
  try {
    response = await fetch(SUPABASE_URL + "/auth/v1/user", {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: "Bearer " + token },
      signal: AbortSignal.timeout(8000)
    });
  } catch {
    return { error: "Could not verify your sign-in.", status: 503 };
  }
  if (!response.ok) return { error: "Your session is invalid or expired.", status: 401 };
  const user = await response.json().catch(() => null);
  const isGoogle = user?.app_metadata?.provider === "google" ||
    (Array.isArray(user?.identities) && user.identities.some(item => item.provider === "google"));
  if (!user?.id || !isGoogle) return { error: "CreatorFlow accepts Google accounts only.", status: 403 };
  return { user };
}
async function serviceRequest(env, path, method = "GET", body, prefer = "") {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Public publishing is not configured: SUPABASE_SERVICE_ROLE_KEY is missing.");
  const response = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    method,
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {})
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(12000)
  });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch {}
  if (!response.ok) throw new Error(data?.message || data?.details || "Project publication database request failed.");
  return data;
}
async function ownedProject(env, projectId, userId) {
  const rows = await serviceRequest(env,
    "projects?id=eq." + encodeURIComponent(projectId) +
    "&user_id=eq." + encodeURIComponent(userId) +
    "&select=id,name&limit=1");
  return Array.isArray(rows) ? rows[0] || null : null;
}

export async function onRequestOptions({ request }) {
  const origin = request.headers.get("Origin") || "";
  return new Response(null, { status: 204, headers: headers(origin) });
}

export async function onRequestGet({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  if (!originAllowed(origin)) return reply({ error: "Origin not allowed." }, 403, origin);
  const auth = await googleUser(request);
  if (auth.error) return reply({ error: auth.error }, auth.status, origin);
  const projectId = new URL(request.url).searchParams.get("project_id") || "";
  if (!UUID.test(projectId)) return reply({ error: "A valid project_id is required." }, 400, origin);
  try {
    const project = await ownedProject(env, projectId, auth.user.id);
    if (!project) return reply({ error: "Project not found." }, 404, origin);
    const rows = await serviceRequest(env,
      "project_publications?project_id=eq." + encodeURIComponent(projectId) +
      "&user_id=eq." + encodeURIComponent(auth.user.id) +
      "&select=slug,published_at&limit=1");
    const publication = Array.isArray(rows) ? rows[0] : null;
    return reply({
      published: !!publication,
      public_url: publication ? new URL("/public-preview.html?slug=" + encodeURIComponent(publication.slug), request.url).href : null,
      published_at: publication?.published_at || null
    }, 200, origin);
  } catch (error) {
    return reply({ error: String(error.message || "Could not read publication status.").slice(0, 300) }, 503, origin);
  }
}

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  if (!originAllowed(origin)) return reply({ error: "Origin not allowed." }, 403, origin);
  const auth = await googleUser(request);
  if (auth.error) return reply({ error: auth.error }, auth.status, origin);
  let body;
  try { body = await request.json(); } catch { return reply({ error: "Invalid JSON." }, 400, origin); }
  const projectId = typeof body?.project_id === "string" ? body.project_id : "";
  const action = body?.action === "unpublish" ? "unpublish" : "publish";
  if (!UUID.test(projectId)) return reply({ error: "A valid project_id is required." }, 400, origin);
  try {
    const project = await ownedProject(env, projectId, auth.user.id);
    if (!project) return reply({ error: "Project not found." }, 404, origin);

    if (action === "unpublish") {
      await serviceRequest(env,
        "project_publications?project_id=eq." + encodeURIComponent(projectId) +
        "&user_id=eq." + encodeURIComponent(auth.user.id),
        "DELETE", undefined, "return=minimal");
      return reply({ published: false, project_id: projectId }, 200, origin);
    }

    const files = await serviceRequest(env,
      "project_files?project_id=eq." + encodeURIComponent(projectId) +
      "&user_id=eq." + encodeURIComponent(auth.user.id) +
      "&select=path,content,mime_type&order=path.asc&limit=20");
    const validation = checkPublicProjectFiles(files);
    if (!validation.passed) {
      return reply({
        error: "This project is not ready for public static publishing.",
        code: "PUBLIC_PUBLISH_VALIDATION_FAILED",
        errors: validation.errors,
        warnings: validation.warnings || []
      }, 422, origin);
    }

    const slug = crypto.randomUUID();
    await serviceRequest(env, "project_publications?on_conflict=project_id", "POST", [{
      project_id: projectId,
      user_id: auth.user.id,
      slug,
      published_at: new Date().toISOString()
    }], "resolution=merge-duplicates,return=minimal");
    return reply({
      published: true,
      project_id: projectId,
      project_name: project.name,
      public_url: new URL("/public-preview.html?slug=" + encodeURIComponent(slug), request.url).href,
      published_at: new Date().toISOString()
    }, 200, origin);
  } catch (error) {
    return reply({ error: String(error.message || "Could not publish this project.").slice(0, 350) }, 503, origin);
  }
}