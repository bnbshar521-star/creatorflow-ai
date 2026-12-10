import { checkPublicProjectFiles } from "../lib/public-project.js";
import { deletePagesProject, deployStaticProject, pagesDeploymentConfigured } from "../lib/pages-deploy.js";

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
async function getPublication(env, projectId, userId) {
  const rows = await serviceRequest(env,
    "project_publications?project_id=eq." + encodeURIComponent(projectId) +
    "&user_id=eq." + encodeURIComponent(userId) +
    "&select=slug,published_at,pages_project_name,pages_deployment_id,pages_url,deployment_status,deployment_error&limit=1");
  return Array.isArray(rows) ? rows[0] || null : null;
}
async function savePublication(env, row) {
  await serviceRequest(env, "project_publications?on_conflict=project_id", "POST", [row],
    "resolution=merge-duplicates,return=minimal");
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
    const publication = await getPublication(env, projectId, auth.user.id);
    return reply({
      published: !!publication && ["success", "active", "idle"].includes(publication.deployment_status),
      public_url: publication?.pages_url || (publication?.slug
        ? new URL("/p/" + encodeURIComponent(publication.slug), request.url).href : null),
      pages_url: publication?.pages_url || null,
      deployment_status: publication?.deployment_status || "not_deployed",
      deployment_error: publication?.deployment_error || null,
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
    const existing = await getPublication(env, projectId, auth.user.id);

    if (action === "unpublish") {
      if (existing?.pages_project_name) {
        try { await deletePagesProject(env, existing.pages_project_name); }
        catch (error) { if (error.status !== 404) throw error; }
      }
      await serviceRequest(env,
        "project_publications?project_id=eq." + encodeURIComponent(projectId) +
        "&user_id=eq." + encodeURIComponent(auth.user.id),
        "DELETE", undefined, "return=minimal");
      return reply({ published: false, project_id: projectId, deployment_status: "unpublished" }, 200, origin);
    }

    if (!pagesDeploymentConfigured(env)) {
      return reply({
        error: "Independent website hosting is not configured yet.",
        code: "CLOUDFLARE_PAGES_NOT_CONFIGURED",
        required_settings: ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"]
      }, 503, origin);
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

    const slug = existing?.slug || crypto.randomUUID();
    const pagesProjectName = existing?.pages_project_name ||
      ("cf-" + auth.user.id.replace(/-/g, "").slice(0, 8) + "-" + projectId.replace(/-/g, "").slice(0, 8));
    const publishedAt = existing?.published_at || new Date().toISOString();
    let deployment;
    try {
      deployment = await deployStaticProject(env, pagesProjectName, files);
    } catch (error) {
      await savePublication(env, {
        project_id: projectId,
        user_id: auth.user.id,
        slug,
        published_at: publishedAt,
        pages_project_name: pagesProjectName,
        pages_deployment_id: existing?.pages_deployment_id || null,
        pages_url: existing?.pages_url || ("https://" + pagesProjectName + ".pages.dev"),
        deployment_status: "failed",
        deployment_error: String(error.message || "Cloudflare Pages deployment failed.").slice(0, 400),
        updated_at: new Date().toISOString()
      });
      return reply({
        error: String(error.message || "Cloudflare Pages deployment failed.").slice(0, 350),
        code: error.code || "PAGES_DEPLOYMENT_FAILED",
        deployment_status: "failed"
      }, error.code === "CLOUDFLARE_PAGES_NOT_CONFIGURED" ? 503 : 502, origin);
    }

    await savePublication(env, {
      project_id: projectId,
      user_id: auth.user.id,
      slug,
      published_at: publishedAt,
      pages_project_name: deployment.project_name,
      pages_deployment_id: deployment.deployment_id,
      pages_url: deployment.pages_url,
      deployment_status: deployment.deployment_status,
      deployment_error: null,
      updated_at: new Date().toISOString()
    });
    return reply({
      published: ["success", "active", "idle"].includes(deployment.deployment_status),
      project_id: projectId,
      project_name: project.name,
      public_url: deployment.pages_url,
      deployment_url: deployment.deployment_url,
      deployment_status: deployment.deployment_status,
      published_at: publishedAt
    }, 200, origin);
  } catch (error) {
    return reply({ error: String(error.message || "Could not publish this project.").slice(0, 350) }, 503, origin);
  }
}
