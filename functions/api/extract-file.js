import { convertDocumentWithDocling } from "../lib/docling-runtime.js";

const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set(["pdf", "docx", "xlsx", "pptx", "rtf", "odt", "ods"]);

function headers(origin = "") {
  const allowed = origin === ALLOWED_ORIGIN || /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  return { "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGIN, "Vary": "Origin", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
}
function json(data, status, origin) { return new Response(JSON.stringify(data), { status, headers: headers(origin) }); }
async function verifyGoogleUser(request) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token || token.length > 8192) return { error: "Sign in with Google first.", status: 401 };
  let response;
  try { response = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) }); }
  catch { return { error: "Could not verify your sign-in.", status: 503 }; }
  if (!response.ok) return { error: "Your session is invalid or expired.", status: 401 };
  const user = await response.json().catch(() => null);
  const google = user?.app_metadata?.provider === "google" || user?.identities?.some((identity) => identity.provider === "google");
  return user?.id && google ? { user } : { error: "CreatorFlow accepts Google accounts only.", status: 403 };
}
export async function onRequestOptions({ request }) {
  const origin = request.headers.get("Origin") || "";
  return new Response(null, { status: 204, headers: headers(origin) });
}
export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  if (origin && origin !== ALLOWED_ORIGIN && !/^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin)) return json({ error: "Origin not allowed." }, 403, origin);
  const auth = await verifyGoogleUser(request);
  if (auth.error) return json({ error: auth.error }, auth.status, origin);
  if (!env.DOCLING_BASE_URL) return json({ error: "Self-hosted Docling is not connected yet.", code: "DOCLING_NOT_CONFIGURED" }, 503, origin);
  let form;
  try { form = await request.formData(); } catch { return json({ error: "Invalid document upload." }, 400, origin); }
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return json({ error: "Choose a document first." }, 400, origin);
  if (file.size > MAX_FILE_BYTES) return json({ error: "Documents must be 10 MB or smaller.", code: "DOCUMENT_TOO_LARGE" }, 413, origin);
  const extension = String(file.name || "").split(".").pop().toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(extension)) return json({ error: "Supported document formats: PDF, DOCX, XLSX, PPTX, RTF, ODT and ODS.", code: "DOCUMENT_TYPE_UNSUPPORTED" }, 415, origin);
  try {
    const result = await convertDocumentWithDocling(env, file);
    return json({
      name: String(file.name).slice(0, 180),
      text: result.text,
      chunks: result.chunks,
      coverage: result.coverage,
      status: result.status,
      processingTime: result.processingTime,
      provider: "self-hosted-docling"
    }, 200, origin);
  } catch (error) {
    const detail = String(error?.message || "Document extraction failed").replace(/[\r\n\t]+/g, " ").slice(0, 220);
    return json({ error: "Could not extract this document.", detail, code: "DOCUMENT_EXTRACTION_FAILED" }, 502, origin);
  }
}
