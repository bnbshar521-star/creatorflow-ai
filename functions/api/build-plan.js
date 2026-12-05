// Authenticated Builder planning endpoint.
// Produces a structured, reviewed implementation blueprint; it does not claim to generate or deploy code.
const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";

function corsHeaders(origin = "") {
  const allowed = origin === ALLOWED_ORIGIN ||
    /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGIN,
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json; charset=utf-8"
  };
}

function json(data, status = 200, origin = "") {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders(origin) });
}

export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: corsHeaders(request.headers.get("Origin") || "") });
}

async function callAgent(namespace, actorName, payload) {
  if (!namespace || typeof namespace.idFromName !== "function" || typeof namespace.get !== "function") {
    throw new Error("Builder agent binding is not configured.");
  }
  const stub = namespace.get(namespace.idFromName(actorName));
  const response = await stub.fetch("https://creatorflow-agent.internal/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Builder agent request failed.");
  if (!result.result || result.result.parse_error) throw new Error("Builder agent returned invalid structured output.");
  return result;
}

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  const allowedOrigin = origin === ALLOWED_ORIGIN ||
    /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  if (origin && !allowedOrigin) return json({ error: "Origin not allowed." }, 403, origin);

  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token || token.length > 8192) {
    return json({ error: "Please sign in with Google to use the Builder.", code: "AUTH_REQUIRED" }, 401, origin);
  }

  let authResponse;
  try {
    authResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { "apikey": SUPABASE_PUBLISHABLE_KEY, "Authorization": `Bearer ${token}` }
    });
  } catch {
    return json({ error: "Could not verify your sign-in. Please try again.", code: "AUTH_VERIFY_FAILED" }, 503, origin);
  }
  if (!authResponse.ok) return json({ error: "Your session is invalid or expired. Please sign in again.", code: "AUTH_INVALID" }, 401, origin);
  const user = await authResponse.json().catch(() => null);
  const isGoogleUser = user?.app_metadata?.provider === "google" ||
    (Array.isArray(user?.identities) && user.identities.some((identity) => identity.provider === "google"));
  if (!user?.id || !isGoogleUser) return json({ error: "CreatorFlow accepts Google accounts only.", code: "GOOGLE_ONLY" }, 403, origin);

  let body;
  try { body = await request.json(); }
  catch { return json({ error: "Invalid JSON request." }, 400, origin); }

  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt || prompt.length > 12000) {
    return json({ error: "Describe the website or application (1–12,000 characters).", code: "INVALID_PROMPT" }, 400, origin);
  }
  const projectContext = typeof body?.projectContext === "string" ? body.projectContext.slice(0, 5000) : "";
  const recentHistory = Array.isArray(body?.recentHistory)
    ? body.recentHistory.slice(-6).map((item) => ({
        role: item?.role === "assistant" ? "assistant" : "user",
        content: String(item?.content || "").slice(0, 1200)
      }))
    : [];
  const conversationId = typeof body?.conversationId === "string" && /^[A-Za-z0-9._:-]{1,100}$/.test(body.conversationId)
    ? body.conversationId : "builder";
  const actorName = `${user.id}:${conversationId}`;
  const payload = {
    latestUserMessage: prompt,
    recentHistory,
    conversationMemory: projectContext
  };

  try {
    const architecture = await callAgent(env.BUILDER_ARCHITECT, actorName, payload);
    const blueprint = architecture.result;
    const review = await callAgent(env.BUILDER_QUALITY, actorName, {
      latestUserMessage: prompt,
      draftReply: JSON.stringify(blueprint).slice(0, 7000),
      recentHistory
    });
    return json({
      status: "blueprint_ready",
      project_type: blueprint.project_type || "web_application",
      blueprint,
      quality_review: review.result,
      ready_for_implementation: review.result?.verdict === "pass",
      note: "This endpoint creates and reviews the technical blueprint. Source-code generation, preview, and deployment are separate implementation stages."
    }, 200, origin);
  } catch (error) {
    const message = String(error?.message || "");
    const missingBinding = /binding is not configured/i.test(message);
    return json({
      error: missingBinding ? "Builder agents are not connected to this Pages deployment yet." : "The Builder could not complete the blueprint. Please try again.",
      code: missingBinding ? "BUILDER_NOT_CONFIGURED" : "BUILDER_PLAN_FAILED"
    }, missingBinding ? 503 : 502, origin);
  }
}
