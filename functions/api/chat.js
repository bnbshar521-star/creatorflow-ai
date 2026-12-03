// CreatorFlow AI — Cloudflare Workers AI chat endpoint.
// Uses Cloudflare's AI binding; no third-party API key is required.
const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Content-Type": "application/json; charset=utf-8",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders });
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON request." }, 400);
  }

  const messages = Array.isArray(body?.messages) ? body.messages : [];
  if (!messages.length || messages.length > 30) {
    return json({ error: "Send between 1 and 30 messages." }, 400);
  }

  const safeMessages = [];
  for (const item of messages) {
    if (!item || !["system", "user", "assistant"].includes(item.role) ||
        typeof item.content !== "string" || item.content.length > 12000) {
      return json({ error: "Invalid message format." }, 400);
    }
    if (item.role !== "system") {
      safeMessages.push({ role: item.role, content: item.content });
    }
  }

  if (!env.AI || typeof env.AI.run !== "function") {
    return json({
      error: "Workers AI is not connected to this Pages project yet.",
      code: "AI_BINDING_NOT_CONFIGURED"
    }, 503);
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
      return json({ error: "Workers AI returned an empty response.", code: "EMPTY_AI_RESPONSE" }, 502);
    }
    return json({ reply: reply.trim(), model: MODEL, role: "central_orchestrator" });
  } catch (error) {
    const message = String(error?.message || "");
    const status = /429|capacity|rate.?limit/i.test(message) ? 429 : 502;
    return json({
      error: status === 429
        ? "The free AI capacity is busy or has reached its daily limit. Please try again later."
        : "Workers AI could not complete this request. Please try again.",
      code: status === 429 ? "AI_CAPACITY_LIMIT" : "AI_PROVIDER_ERROR"
    }, status);
  }
}
