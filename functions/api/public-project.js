import { checkPublicProjectFiles } from "../lib/public-project.js";

const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function headers(origin = "") {
  const allowed = origin === ALLOWED_ORIGIN || /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  };
}
function reply(data, status = 200, origin = "") {
  return new Response(JSON.stringify(data), { status, headers: headers(origin) });
}
async function serviceRequest(env, path) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Public project delivery is not configured.");
  const response = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    headers: { apikey: key, Authorization: "Bearer " + key },
    signal: AbortSignal.timeout(12000)
  });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch {}
  if (!response.ok) throw new Error(data?.message || "Public project lookup failed.");
  return data;
}
export async function onRequestOptions({ request }) {
  const origin = request.headers.get("Origin") || "";
  return new Response(null, { status: 204, headers: headers(origin) });
}
export async function onRequestGet({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  const allowed = !origin || origin === ALLOWED_ORIGIN || /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  if (!allowed) return reply({ error: "Origin not allowed." }, 403, origin);
  const slug = new URL(request.url).searchParams.get("slug") || "";
  if (!UUID.test(slug)) return reply({ error: "Invalid or missing public project link." }, 400, origin);
  try {
    const publications = await serviceRequest(env,
      "project_publications?slug=eq." + encodeURIComponent(slug) + "&select=project_id,user_id&limit=1");
    const publication = Array.isArray(publications) ? publications[0] : null;
    if (!publication) return reply({ error: "This public project link is unavailable or has been unpublished." }, 404, origin);

    const [projects, files] = await Promise.all([
      serviceRequest(env,
        "projects?id=eq." + encodeURIComponent(publication.project_id) +
        "&user_id=eq." + encodeURIComponent(publication.user_id) +
        "&select=name&limit=1"),
      serviceRequest(env,
        "project_files?project_id=eq." + encodeURIComponent(publication.project_id) +
        "&user_id=eq." + encodeURIComponent(publication.user_id) +
        "&select=path,content,mime_type&order=path.asc&limit=20")
    ]);
    const project = Array.isArray(projects) ? projects[0] : null;
    if (!project || !Array.isArray(files) || !files.length) return reply({ error: "Published project files could not be found." }, 404, origin);
    const validation = checkPublicProjectFiles(files);
    if (!validation.passed) return reply({ error: "The published project is no longer valid for static delivery.", errors: validation.errors }, 409, origin);
    return reply({
      project: { name: project.name },
      files: files.map(file => ({ path: file.path, content: file.content, mime_type: file.mime_type }))
    }, 200, origin);
  } catch (error) {
    return reply({ error: String(error.message || "Could not load the public project.").slice(0, 300) }, 503, origin);
  }
}