import { chunkDocumentText } from "../lib/document-chunks.js";
import { runTextModel } from "../lib/open-source-runtime.js";

const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";
const TABLE_URL = `${SUPABASE_URL}/rest/v1/document_analysis_jobs`;
const MAX_SOURCE_CHARS = 100000;
const LEASE_MS = 180000;

function cors(origin = "") {
  const allowed = origin === ALLOWED_ORIGIN ||
    /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGIN,
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  };
}
function json(data, status = 200, origin = "") {
  return new Response(JSON.stringify(data), { status, headers: cors(origin) });
}
export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: cors(request.headers.get("Origin") || "") });
}
async function authenticate(request) {
  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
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
  const google = user?.app_metadata?.provider === "google" ||
    user?.identities?.some(identity => identity.provider === "google");
  return user?.id && google ? { token, user } : { error: "CreatorFlow accepts Google accounts only.", status: 403 };
}
async function db(token, path = "", options = {}) {
  const response = await fetch(`${TABLE_URL}${path}`, {
    method: options.method || "GET",
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Prefer: options.prefer || "return=representation"
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: AbortSignal.timeout(10000)
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`Document job storage failed (${response.status}).`);
  return Array.isArray(payload) ? payload : payload ? [payload] : [];
}
function safeJob(job) {
  if (!job) return null;
  return {
    id: job.id, document_name: job.document_name, status: job.status,
    next_chunk_index: job.next_chunk_index, total_chunks: job.total_chunks,
    completed_chunks: Array.isArray(job.chunk_summaries) ? job.chunk_summaries.length : 0,
    summaries: job.chunk_summaries || [], error_message: job.error_message || null,
    created_at: job.created_at, updated_at: job.updated_at, finished_at: job.finished_at
  };
}
async function runNextChunk(env, token, job) {
  const chunks = chunkDocumentText(job.source_text);
  if (!chunks.length) throw new Error("The saved document has no readable text.");
  if (job.next_chunk_index >= chunks.length) return job;
  const index = job.next_chunk_index;
  const leaseToken = crypto.randomUUID();
  const leaseUntil = new Date(Date.now() + LEASE_MS).toISOString();
  const claimed = await db(token,
    `?id=eq.${encodeURIComponent(job.id)}&next_chunk_index=eq.${index}&or=(lease_until.is.null,lease_until.lt.${encodeURIComponent(new Date().toISOString())})`,
    { method: "PATCH", body: { lease_token: leaseToken, lease_until: leaseUntil, status: "running", total_chunks: chunks.length, error_message: null } }
  );
  if (!claimed.length) throw Object.assign(new Error("This document is already being processed. Refresh its status shortly."), { status: 409 });
  try {
    const chunk = chunks[index];
    const prior = Array.isArray(job.chunk_summaries) ? job.chunk_summaries.slice(-2) : [];
    const result = await runTextModel(env, {
      temperature: 0.15,
      max_tokens: 700,
      messages: [
        { role: "system", content: "You are CreatorFlow's document analyst. Analyze only the supplied excerpt. Extract key facts, decisions, figures, risks, and unresolved questions. Do not invent missing details. Cite claims as [Chunk N]. State when context is missing." },
        { role: "user", content: [
          `Document excerpt [Chunk ${index + 1} of ${chunks.length}], source characters ${chunk.start}-${chunk.end}:`,
          chunk.content,
          prior.length ? `Previous chunk notes (context only):\n${prior.map(item => item.summary).join("\n").slice(0, 1600)}` : ""
        ].filter(Boolean).join("\n\n") }
      ]
    });
    const summary = String(result?.response || "").trim().slice(0, 2400);
    if (!summary) throw new Error("The model returned an empty chunk summary.");
    const summaries = [...(Array.isArray(job.chunk_summaries) ? job.chunk_summaries : []), {
      index, start: chunk.start, end: chunk.end, summary
    }];
    const next = index + 1;
    const updated = await db(token,
      `?id=eq.${encodeURIComponent(job.id)}&lease_token=eq.${leaseToken}`,
      { method: "PATCH", body: {
        chunk_summaries: summaries, next_chunk_index: next,
        status: next >= chunks.length ? "completed" : "paused",
        lease_token: null, lease_until: null, error_message: null,
        updated_at: new Date().toISOString(),
        finished_at: next >= chunks.length ? new Date().toISOString() : null
      } }
    );
    if (!updated.length) throw new Error("The analysis checkpoint could not be saved.");
    return updated[0];
  } catch (error) {
    await db(token, `?id=eq.${encodeURIComponent(job.id)}&lease_token=eq.${leaseToken}`, {
      method: "PATCH",
      body: {
        status: "paused", lease_token: null, lease_until: null,
        error_message: String(error?.message || "Chunk analysis failed.").slice(0, 1000),
        updated_at: new Date().toISOString()
      }
    }).catch(() => {});
    throw error;
  }
}
export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  if (origin && origin !== ALLOWED_ORIGIN && !/^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin)) return json({ error: "Origin not allowed." }, 403, origin);
  const auth = await authenticate(request);
  if (auth.error) return json({ error: auth.error }, auth.status, origin);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON body." }, 400, origin); }
  try {
    let job;
    if (body?.action === "start") {
      const source = typeof body.text === "string" ? body.text.replace(/\r\n?/g, "\n").trim() : "";
      const name = typeof body.name === "string" ? body.name.trim().slice(0, 180) : "Document";
      if (!source || source.length > MAX_SOURCE_CHARS) return json({ error: "Document text must contain 1–100,000 characters.", code: "INVALID_DOCUMENT_TEXT" }, 400, origin);
      const chunks = chunkDocumentText(source);
      const inserted = await db(auth.token, "", { method: "POST", body: {
        user_id: auth.user.id, document_name: name || "Document", source_text: source,
        status: "pending", next_chunk_index: 0, chunk_summaries: [], total_chunks: chunks.length
      } });
      if (!inserted.length) throw new Error("Could not create a document analysis job.");
      job = inserted[0];
    } else if (body?.action === "continue" && typeof body.jobId === "string" && /^[0-9a-f-]{36}$/i.test(body.jobId)) {
      const found = await db(auth.token, `?id=eq.${encodeURIComponent(body.jobId)}&select=*`);
      if (!found.length) return json({ error: "Document job not found.", code: "JOB_NOT_FOUND" }, 404, origin);
      job = found[0];
    } else return json({ error: "Use action 'start' with text or 'continue' with a jobId." }, 400, origin);
    if (job.status !== "completed") {
      try {
        job = await runNextChunk(env, auth.token, job);
      } catch (stepError) {
        const refreshed = await db(auth.token, `?id=eq.${encodeURIComponent(job.id)}&select=*`).catch(() => []);
        if (refreshed.length) {
          const saved = refreshed[0];
          return json({
            job: safeJob(saved),
            next_action: saved.status === "completed" ? null : "continue",
            warning: "This analysis step paused. The saved job can be resumed when the model service is available."
          }, 200, origin);
        }
        throw stepError;
      }
    }
    return json({ job: safeJob(job), next_action: job.status === "completed" ? null : "continue" }, 200, origin);
  } catch (error) {
    const status = Number(error?.status) || 502;
    return json({ error: status === 409 ? error.message : "Document analysis could not complete this step.", detail: String(error?.message || "").slice(0, 220) }, status, origin);
  }
}
export async function onRequestGet({ request }) {
  const origin = request.headers.get("Origin") || "";
  if (origin && origin !== ALLOWED_ORIGIN && !/^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin)) return json({ error: "Origin not allowed." }, 403, origin);
  const auth = await authenticate(request);
  if (auth.error) return json({ error: auth.error }, auth.status, origin);
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "A valid job id is required." }, 400, origin);
  try {
    const rows = await db(auth.token, `?id=eq.${encodeURIComponent(id)}&select=*`);
    if (!rows.length) return json({ error: "Document job not found." }, 404, origin);
    return json({ job: safeJob(rows[0]) }, 200, origin);
  } catch (error) { return json({ error: "Could not read document analysis status.", detail: String(error?.message || "").slice(0, 180) }, 502, origin); }
}

export async function onRequestDelete({ request }) {
  const origin = request.headers.get("Origin") || "";
  if (origin && origin !== ALLOWED_ORIGIN && !/^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin)) return json({ error: "Origin not allowed." }, 403, origin);
  const auth = await authenticate(request);
  if (auth.error) return json({ error: auth.error }, auth.status, origin);
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "A valid job id is required." }, 400, origin);
  try {
    await db(auth.token, `?id=eq.${encodeURIComponent(id)}`, { method: "DELETE", prefer: "return=minimal" });
    return json({ deleted: true }, 200, origin);
  } catch (error) {
    return json({ error: "Could not delete this document analysis job.", detail: String(error?.message || "").slice(0, 180) }, 502, origin);
  }
}
