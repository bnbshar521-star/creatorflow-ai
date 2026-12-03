// Server-side OpenAI-compatible chat proxy for Netlify.
// Store the provider key in Netlify environment variables, never in browser code.
const allowedOrigin = process.env.CREATORFLOW_ALLOWED_ORIGIN;
const corsHeaders = allowedOrigin ? {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
} : {};

const reply = (statusCode, body) => ({
  statusCode,
  headers: {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    ...corsHeaders
  },
  body: JSON.stringify(body)
});

export async function handler(event) {
  const origin = event.headers?.origin || event.headers?.Origin;
  if (allowedOrigin && origin && origin !== allowedOrigin) {
    return reply(403, { error: "Origin not allowed." });
  }
  if (event.httpMethod === "OPTIONS") return reply(204, {});
  if (event.httpMethod !== "POST") return reply(405, { error: "Method not allowed" });
  const key = process.env.OPENAI_API_KEY;
  if (!key) return reply(503, { error: "AI service is not configured. Add OPENAI_API_KEY to the hosting environment." });
  if (typeof event.body === "string" && event.body.length > 5_500_000) {
    return reply(413, { error: "Request is too large. Reduce the number or size of attached images." });
  }
  let input;
  try { input = JSON.parse(event.body || "{}"); } catch { return reply(400, { error: "Invalid JSON body" }); }
  if (!Array.isArray(input.messages) || input.messages.length < 1 || input.messages.length > 40) {
    return reply(400, { error: "A valid conversation of 1–40 messages is required." });
  }
  let imageCount = 0;
  let totalImageChars = 0;
  const messages = input.messages.map((m) => {
    const role = ["system", "user", "assistant"].includes(m?.role) ? m.role : "user";
    if (typeof m?.content === "string") return { role, content: m.content.slice(0, 12000) };
    if (!Array.isArray(m?.content) || m.content.length > 5) return { role, content: "" };
    const parts = [];
    for (const part of m.content) {
      if (part?.type === "text" && typeof part.text === "string") {
        parts.push({ type: "text", text: part.text.slice(0, 12000) });
        continue;
      }
      const url = part?.image_url?.url;
      if (part?.type === "image_url" && typeof url === "string" &&
          /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(url) &&
          url.length <= 1_400_000 && imageCount < 3 && totalImageChars + url.length <= 4_200_000) {
        imageCount += 1;
        totalImageChars += url.length;
        parts.push({ type: "image_url", image_url: { url } });
      }
    }
    return { role, content: parts };
  });
  if (messages.some(m => typeof m.content === "string" ? !m.content.trim() : !m.content.some(part => part.type === "text" && part.text.trim()))) {
    return reply(400, { error: "Message content cannot be empty or contains unsupported image data." });
  }
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const upstream = await fetch(base + "/chat/completions", {
      method: "POST",
      headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.OPENAI_CHAT_MODEL || "gpt-4o-mini",
        messages,
        temperature: 0.7
      }),
      signal: controller.signal
    });
    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) return reply(upstream.status, { error: payload.error?.message || "The AI provider request failed." });
    const content = payload.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) return reply(502, { error: "The AI provider returned an empty response." });
    return reply(200, { choices: [{ message: { role: "assistant", content } }] });
  } catch (error) {
    return reply(502, {
      error: error?.name === "AbortError" ? "The AI provider timed out. Please try again." : "Could not reach the AI provider."
    });
  } finally {
    clearTimeout(timeout);
  }
}
