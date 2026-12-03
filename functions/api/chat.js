// CreatorFlow AI — secure server-side chat endpoint (Cloudflare Pages Function)
// Add OPENAI_API_KEY as a Cloudflare Pages secret before enabling live AI.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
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
    safeMessages.push({ role: item.role, content: item.content });
  }

  if (!env.OPENAI_API_KEY) {
    return json({
      error: "The central AI is not configured yet.",
      code: "OPENAI_KEY_NOT_CONFIGURED"
    }, 503);
  }

  const model = env.OPENAI_MODEL || "gpt-4o-mini";
  try {
    const upstream = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content: "You are the central assistant for CreatorFlow AI. Understand the user's goal, respond clearly, and do not claim that specialist agents or external tools have run unless they are actually connected and invoked."
          },
          ...safeMessages.filter(message => message.role !== "system")
        ],
        temperature: 0.7
      })
    });

    const result = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      return json({
        error: result?.error?.message || "The AI provider returned an error.",
        code: "AI_PROVIDER_ERROR"
      }, upstream.status === 429 ? 429 : 502);
    }

    const reply = result?.choices?.[0]?.message?.content;
    if (typeof reply !== "string" || !reply.trim()) {
      return json({ error: "The AI provider returned an empty response." }, 502);
    }
    return json({ reply, model, role: "central_orchestrator" });
  } catch {
    return json({ error: "Could not reach the AI provider.", code: "UPSTREAM_UNAVAILABLE" }, 502);
  }
}
