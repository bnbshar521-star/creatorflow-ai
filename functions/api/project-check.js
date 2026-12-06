import { checkProjectFiles } from "../lib/project-check.js";

const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";
const allowedOrigin = origin => !origin || origin === ALLOWED_ORIGIN || /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
function reply(data, status, origin) {
  return new Response(JSON.stringify(data), { status, headers: {
    "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store",
    "Access-Control-Allow-Origin":allowedOrigin(origin) ? (origin || ALLOWED_ORIGIN) : ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods":"POST, OPTIONS", "Access-Control-Allow-Headers":"Content-Type, Authorization", "Vary":"Origin"
  }});
}
async function googleUser(request) {
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token || token.length > 8192) return { error:"Sign in with Google first.", status:401 };
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers:{ apikey:SUPABASE_PUBLISHABLE_KEY, Authorization:`Bearer ${token}` }, signal:AbortSignal.timeout(8000) });
  } catch { return { error:"Could not verify your sign-in.", status:503 }; }
  if (!response.ok) return { error:"Your session is invalid or expired.", status:401 };
  const user = await response.json().catch(() => null);
  const google = user?.app_metadata?.provider === "google" || user?.identities?.some(identity => identity.provider === "google");
  if (!user?.id || !google) return { error:"CreatorFlow accepts Google accounts only.", status:403 };
  return { user };
}
export async function onRequestOptions({request}) {
  const origin = request.headers.get("Origin") || "";
  return new Response(null, {status:204, headers:reply({},204,origin).headers});
}
export async function onRequestPost({request}) {
  const origin = request.headers.get("Origin") || "";
  if (!allowedOrigin(origin)) return reply({error:"Origin not allowed."},403,origin);
  const auth = await googleUser(request);
  if (auth.error) return reply({error:auth.error},auth.status,origin);
  let body;
  try { body = await request.json(); } catch { return reply({error:"Invalid JSON request."},400,origin); }
  const result = checkProjectFiles(body?.files);
  return reply({ ...result, checked_for_user: auth.user.id },200,origin);
}
