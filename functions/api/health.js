import { normalizeServiceBaseUrl } from "../lib/open-source-runtime.js";

const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";

function response(data, status, origin) {
  const allowed = origin === ALLOWED_ORIGIN || /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  return Response.json(data, {
    status,
    headers: {
      "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGIN,
      "Vary": "Origin",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Cache-Control": "no-store"
    }
  });
}

async function verifyGoogleUser(request) {
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token || token.length > 8192) return { status: 401, error: "Sign in with Google to inspect service readiness." };
  let auth;
  try {
    auth = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000)
    });
  } catch {
    return { status: 503, error: "Could not verify your sign-in." };
  }
  if (!auth.ok) return { status: 401, error: "Your session is invalid or expired." };
  const user = await auth.json().catch(() => null);
  const google = user?.app_metadata?.provider === "google" ||
    user?.identities?.some((identity) => identity.provider === "google");
  return user?.id && google ? { user } : { status: 403, error: "CreatorFlow accepts Google accounts only." };
}

export async function onRequestOptions({ request }) {
  const origin = request.headers.get("Origin") || "";
  return new Response(null, { status: 204, headers: {
    "Access-Control-Allow-Origin": origin === ALLOWED_ORIGIN || /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin) ? origin : ALLOWED_ORIGIN,
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type"
  }});
}

export async function onRequestGet({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  if (origin && origin !== ALLOWED_ORIGIN && !/^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin)) {
    return response({ error: "Origin not allowed." }, 403, origin);
  }
  const auth = await verifyGoogleUser(request);
  if (auth.error) return response({ error: auth.error, code: "AUTH_REQUIRED" }, auth.status, origin);

  let inference = { status: "not_configured" };
  if (env.OLLAMA_BASE_URL) {
    try {
      const base = normalizeServiceBaseUrl(env.OLLAMA_BASE_URL);
      const headers = { Accept: "application/json" };
      if (env.OLLAMA_API_KEY) headers.Authorization = `Bearer ${env.OLLAMA_API_KEY}`;
      const probe = await fetch(`${base}/api/tags`, { headers, redirect: "error", signal: AbortSignal.timeout(6000) });
      const data = await probe.json().catch(() => ({}));
      if (!probe.ok) inference = { status: "unreachable" };
      else {
        const models = Array.isArray(data.models) ? data.models : [];
        const wanted = env.OLLAMA_MODEL || "qwen3:8b";
        const installed = models.some((item) => item?.name === wanted || item?.model === wanted);
        inference = { status: installed ? "ready" : "model_missing", model: wanted };
      }
    } catch {
      inference = { status: "unreachable" };
    }
  }

  const strictOss = env.OSS_ONLY === "true";
  const inferenceReady = inference.status === "ready";
  const coreBindingsReady = !!env.MESSAGE_ANALYZER && !!env.INTENT_ANALYZER &&
    !!env.TASK_PLANNER && !!env.FACT_CHECKER && !!env.QUALITY_CONTROLLER;
  const specialistReady = inferenceReady && coreBindingsReady &&
    (!strictOss || env.OSS_SPECIALISTS_READY === "true");
  const builderBindingsReady = !!env.BUILD_TASKS && !!env.BUILDER_ARCHITECT &&
    !!env.BUILDER_QUALITY && !!env.WEBSITE_BUILDER && !!env.APP_BUILDER;
  const services = {
    central_model: inference,
    specialist_agents: {
      status: specialistReady ? "ready" : !inferenceReady ? "blocked_by_model_readiness"
        : !coreBindingsReady ? "missing_bindings" : "readiness_confirmation_required"
    },
    website_app_builder: {
      status: specialistReady && builderBindingsReady ? "configured"
        : !builderBindingsReady ? "missing_bindings" : "not_ready"
    },
    live_search: {
      status: env.SEARCH_DB && env.SEARXNG_BASE_URL ? "configured"
        : env.SEARCH_DB ? "private_index_only" : env.SEARXNG_BASE_URL ? "searxng_only" : "not_configured"
    },
    document_extraction: { status: env.DOCLING_BASE_URL ? "configured" : "not_configured" },
    speech_to_text: { status: env.WHISPER_BASE_URL ? "configured" : "not_configured" },
    image_generation: { status: env.COMFYUI_BASE_URL && env.COMFYUI_WORKFLOW_JSON ? "configured" : "not_configured" },
    workspace_storage: { status: "supabase_auth_and_user_scoped_api" }
  };
  const ready = inferenceReady && specialistReady;
  return response({
    status: ready ? "core_ready" : "core_blocked",
    strict_open_source_mode: strictOss,
    services,
    note: "Configuration checks are not end-to-end acceptance tests. A service marked configured still requires a real feature test."
  }, 200, origin);
}
