const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";
const MAX_FILES = 20;
const MAX_FILE_CHARS = 30000;
const MAX_TOTAL_CHARS = 120000;

function headers(origin = "") {
  const allowed = origin === ALLOWED_ORIGIN || /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGIN,
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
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
export function safePath(value) {
  const path = typeof value === "string" ? value.trim() : "";
  if (!path || path.length > 180 || path.startsWith("/") || path.includes("\\") ||
      /[\u0000-\u001f]/.test(path) ||
      path.split("/").some((part) => !part || part === "." || part === "..")) return false;
  const base = path.split("/").pop().toLowerCase();
  return base !== ".env" && !base.startsWith(".env.") && !/^secrets?\./i.test(base);
}
function mimeFor(path) {
  const ext = path.split(".").pop().toLowerCase();
  return ({ html:"text/html", css:"text/css", js:"text/javascript", mjs:"text/javascript", json:"application/json", svg:"image/svg+xml", md:"text/markdown", txt:"text/plain", xml:"application/xml" })[ext] || "text/plain";
}
export function validateWorkspaceFiles(rawFiles) {
  if (!Array.isArray(rawFiles) || rawFiles.length < 1 || rawFiles.length > MAX_FILES) return { error: "Provide between 1 and 20 project files." };
  const seen = new Set();
  const files = [];
  let total = 0;
  for (const file of rawFiles) {
    const path = typeof file?.path === "string" ? file.path.trim() : "";
    const content = typeof file?.content === "string" ? file.content : "";
    if (!safePath(path) || !content || content.length > MAX_FILE_CHARS || seen.has(path)) return { error: "A project file has an unsafe path, duplicate name, empty content, or exceeds the 30,000 character limit." };
    seen.add(path); total += content.length;
    files.push({ path, content, mime_type: mimeFor(path) });
  }
  if (total > MAX_TOTAL_CHARS) return { error: "The project exceeds the 120,000 character workspace limit." };
  return { files, total };
}
async function currentGoogleUser(request, origin) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token || token.length > 8192) return { error: reply({ error:"Sign in with Google to access your project workspace.", code:"AUTH_REQUIRED" },401,origin) };
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers:{ apikey:SUPABASE_PUBLISHABLE_KEY, Authorization:`Bearer ${token}` } });
  } catch { return { error: reply({ error:"Could not verify your sign-in.", code:"AUTH_VERIFY_FAILED" },503,origin) }; }
  if (!response.ok) return { error: reply({ error:"Your session is invalid or expired. Please sign in again.", code:"AUTH_INVALID" },401,origin) };
  const user = await response.json().catch(()=>null);
  const google = user?.app_metadata?.provider === "google" || (Array.isArray(user?.identities) && user.identities.some(x=>x.provider==="google"));
  if (!user?.id || !google) return { error: reply({ error:"CreatorFlow accepts Google accounts only.", code:"GOOGLE_ONLY" },403,origin) };
  return { user, token };
}
async function rest(path, token, method = "GET", body, prefer = "") {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {})
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch {}
  if (!response.ok) {
    const error = new Error(data?.message || data?.details || "Workspace database request failed.");
    error.status = response.status;
    throw error;
  }
  return data;
}

export async function onRequestOptions({ request }) {
  return new Response(null, { status:204, headers:headers(request.headers.get("Origin") || "") });
}

export async function onRequestGet({ request }) {
  const origin = request.headers.get("Origin") || "";
  if (!allowedOrigin(origin)) return reply({error:"Origin not allowed."},403,origin);
  const auth = await currentGoogleUser(request,origin);
  if (auth.error) return auth.error;
  const url = new URL(request.url);
  const projectId = url.searchParams.get("project_id");
  try {
    if (!projectId) {
      const projects = await rest("projects?select=id,name,brief,created_at,updated_at&order=updated_at.desc&limit=100",auth.token);
      return reply({projects:Array.isArray(projects)?projects:[]},200,origin);
    }
    if (!/^[0-9a-f-]{36}$/i.test(projectId)) return reply({error:"Invalid project id."},400,origin);
    const [projects,files] = await Promise.all([
      rest(`projects?id=eq.${encodeURIComponent(projectId)}&select=id,name,brief,created_at,updated_at&limit=1`,auth.token),
      rest(`project_files?project_id=eq.${encodeURIComponent(projectId)}&select=path,content,mime_type,updated_at&order=path.asc&limit=20`,auth.token)
    ]);
    if (!Array.isArray(projects) || !projects.length) return reply({error:"Project not found."},404,origin);
    return reply({project:projects[0],files:Array.isArray(files)?files:[]},200,origin);
  } catch (error) {
    return reply({error:"Could not load the project workspace.",detail:String(error.message||"").slice(0,300)},error.status||502,origin);
  }
}

export async function onRequestPost({ request }) {
  const origin = request.headers.get("Origin") || "";
  if (!allowedOrigin(origin)) return reply({error:"Origin not allowed."},403,origin);
  const auth = await currentGoogleUser(request,origin);
  if (auth.error) return auth.error;
  let body;
  try { body = await request.json(); } catch { return reply({error:"Invalid JSON."},400,origin); }
  const name = typeof body?.name === "string" ? body.name.trim().slice(0,60) : "";
  const brief = typeof body?.brief === "string" ? body.brief.trim().slice(0,4000) : "";
  const projectId = typeof body?.project_id === "string" ? body.project_id : "";
  const rawFiles = Array.isArray(body?.files) ? body.files : [];
  if (!name && !projectId) return reply({error:"A project name is required."},400,origin);
  const validation = validateWorkspaceFiles(rawFiles);
  if (validation.error) return reply({error:validation.error,code:"INVALID_PROJECT_FILES"},400,origin);
  const files = validation.files;
  try {
    let project;
    if (projectId) {
      if (!/^[0-9a-f-]{36}$/i.test(projectId)) return reply({error:"Invalid project id."},400,origin);
      const owned = await rest(`projects?id=eq.${encodeURIComponent(projectId)}&select=id,name,brief&limit=1`,auth.token);
      if (!Array.isArray(owned) || !owned.length) return reply({error:"Project not found."},404,origin);
      project = owned[0];
    } else {
      const created = await rest("projects?select=id,name,brief,created_at,updated_at",auth.token,"POST",{user_id:auth.user.id,name,brief},"return=representation");
      project = Array.isArray(created) ? created[0] : null;
      if (!project?.id) throw new Error("Project record was not returned.");
    }
    if (projectId) {
      const existing = await rest(`project_files?project_id=eq.${encodeURIComponent(project.id)}&select=path,content&limit=21`,auth.token);
      const merged = new Map((Array.isArray(existing) ? existing : []).map(file => [file.path,file.content]));
      for (const file of files) merged.set(file.path,file.content);
      const totalAfterSave = [...merged.values()].reduce((sum,content)=>sum+String(content).length,0);
      if (merged.size > MAX_FILES || totalAfterSave > MAX_TOTAL_CHARS) {
        return reply({error:"This project would exceed the workspace limit of 20 files or 120,000 characters."},413,origin);
      }
    }
    const rows = files.map(file=>({project_id:project.id,user_id:auth.user.id,...file}));
    await rest("project_files?on_conflict=project_id%2Cpath",auth.token,"POST",rows,"resolution=merge-duplicates,return=minimal");
    return reply({saved:true,project,files_saved:rows.length,preview_ready:files.some(f=>f.path.toLowerCase().endsWith(".html"))},200,origin);
  } catch (error) {
    return reply({error:"Could not save the project files.",detail:String(error.message||"").slice(0,300)},error.status||502,origin);
  }
}

export async function onRequestPatch({ request }) {
  const origin = request.headers.get("Origin") || "";
  if (!allowedOrigin(origin)) return reply({error:"Origin not allowed."},403,origin);
  const auth = await currentGoogleUser(request,origin);
  if (auth.error) return auth.error;
  let body;
  try { body = await request.json(); } catch { return reply({error:"Invalid JSON."},400,origin); }
  const projectId = String(body?.project_id || "");
  const path = String(body?.path || "").trim();
  const content = typeof body?.content === "string" ? body.content : "";
  if (!/^[0-9a-f-]{36}$/i.test(projectId) || !safePath(path) || !content || content.length > MAX_FILE_CHARS) {
    return reply({error:"Invalid project file update."},400,origin);
  }
  try {
    const owned = await rest(`projects?id=eq.${encodeURIComponent(projectId)}&select=id&limit=1`,auth.token);
    if (!Array.isArray(owned) || !owned.length) return reply({error:"Project not found."},404,origin);
    const rows = await rest(`project_files?project_id=eq.${encodeURIComponent(projectId)}&select=path,content&limit=21`,auth.token);
    if (!Array.isArray(rows) || !rows.some(file=>file.path===path)) return reply({error:"File not found."},404,origin);
    const totalAfterSave = rows.reduce((sum,file)=>sum+(file.path===path?content:String(file.content||"")).length,0);
    if (rows.length > MAX_FILES || totalAfterSave > MAX_TOTAL_CHARS) return reply({error:"This edit would exceed the workspace size limit."},413,origin);
    await rest(`project_files?project_id=eq.${encodeURIComponent(projectId)}&path=eq.${encodeURIComponent(path)}`,auth.token,"PATCH",{content,mime_type:mimeFor(path)},"return=minimal");
    return reply({saved:true,path},200,origin);
  } catch (error) {
    return reply({error:"Could not update the project file.",detail:String(error.message||"").slice(0,300)},error.status||502,origin);
  }
}
