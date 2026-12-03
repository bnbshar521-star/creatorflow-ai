// CreatorFlow AI — authenticated Cloudflare Workers AI chat endpoint.
// Only signed-in Google users can use the AI route.
const MODEL = "@cf/google/gemma-4-26b-a4b-it";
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
    "Content-Type": "application/json; charset=utf-8",
  };
}

function json(data, status = 200, origin = "") {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders(origin) });
}

export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: corsHeaders(request.headers.get("Origin") || "") });
}

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  const headers = corsHeaders(origin);
  const allowedOrigin = origin === ALLOWED_ORIGIN ||
    /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  if (origin && !allowedOrigin) return json({ error: "Origin not allowed." }, 403, origin);

  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token || token.length > 8192) {
    return json({ error: "Please sign in with Google to use CreatorFlow AI.", code: "AUTH_REQUIRED" }, 401, origin);
  }

  let verifiedUser;
  try {
    const authResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        "apikey": SUPABASE_PUBLISHABLE_KEY,
        "Authorization": `Bearer ${token}`,
      },
    });
    if (!authResponse.ok) {
      return json({ error: "Your session is invalid or expired. Please sign in again.", code: "AUTH_INVALID" }, 401, origin);
    }
    verifiedUser = await authResponse.json();
  } catch {
    return json({ error: "Could not verify your sign-in. Please try again.", code: "AUTH_VERIFY_FAILED" }, 503, origin);
  }

  const isGoogleUser = verifiedUser?.app_metadata?.provider === "google" ||
    (Array.isArray(verifiedUser?.identities) && verifiedUser.identities.some((identity) => identity.provider === "google"));
  if (!verifiedUser?.id || !isGoogleUser) {
    return json({ error: "CreatorFlow accepts Google accounts only.", code: "GOOGLE_ONLY" }, 403, origin);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON request." }, 400, origin);
  }

  const messages = Array.isArray(body?.messages) ? body.messages : [];
  if (!messages.length || messages.length > 30) {
    return json({ error: "Send between 1 and 30 messages." }, 400, origin);
  }

  const safeMessages = [];
  for (const item of messages) {
    if (!item || !["system", "user", "assistant"].includes(item.role) ||
        typeof item.content !== "string" || item.content.length > 12000) {
      return json({ error: "Invalid message format." }, 400, origin);
    }
    if (item.role !== "system") safeMessages.push({ role: item.role, content: item.content });
  }

  if (!env.AI || typeof env.AI.run !== "function") {
    return json({
      error: "Workers AI is not connected to this Pages project yet.",
      code: "AI_BINDING_NOT_CONFIGURED"
    }, 503, origin);
  }

  try {
    const result = await env.AI.run(MODEL, {
      messages: [
        {
          role: "system",
          content: "You are the central assistant for CreatorFlow AI. Understand the user's goal, respond clearly in the user's language, and do not claim that specialist agents or external tools have run unless they are actually connected and invoked."
        },
        ...safeMessages
      ],
      temperature: 0.25,
      max_tokens: 1400,
      chat_template_kwargs: { enable_thinking: false }
    });

    const reply = result?.response || result?.choices?.[0]?.message?.content;
    if (typeof reply !== "string" || !reply.trim()) {
      return json({ error: "Workers AI returned an empty response.", code: "EMPTY_AI_RESPONSE" }, 502, origin);
    }
    return json({ reply: reply.trim(), model: MODEL, role: "central_orchestrator" }, 200, origin);
  } catch (error) {
    const message = String(error?.message || "");
    const status = /429|capacity|rate.?limit/i.test(message) ? 429 : 502;
    return json({
      error: status === 429
        ? "The free AI capacity is busy or has reached its daily limit. Please try again later."
        : "Workers AI could not complete this request. Please try again.",
      code: status === 429 ? "AI_CAPACITY_LIMIT" : "AI_PROVIDER_ERROR"
    }, status, origin);
  }
}
