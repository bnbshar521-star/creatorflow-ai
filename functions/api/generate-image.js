// CreatorFlow AI — authenticated image generation endpoint.
const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";

function headers(origin = "") {
  const allowed = origin === ALLOWED_ORIGIN ||
    /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGIN,
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  };
}
function reply(data, status, origin) {
  return new Response(JSON.stringify(data), { status, headers: headers(origin) });
}
export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: headers(request.headers.get("Origin") || "") });
}
export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  const allowed = origin === ALLOWED_ORIGIN ||
    /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  if (origin && !allowed) return reply({ error: "Origin not allowed." }, 403, origin);

  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token || token.length > 8192) {
    return reply({ error: "Please sign in with Google to generate images.", code: "AUTH_REQUIRED" }, 401, origin);
  }

  let user;
  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { "apikey": SUPABASE_PUBLISHABLE_KEY, "Authorization": `Bearer ${token}` }
    });
    if (!response.ok) return reply({ error: "Your session is invalid or expired. Sign in again.", code: "AUTH_INVALID" }, 401, origin);
    user = await response.json();
  } catch {
    return reply({ error: "Could not verify your sign-in. Try again.", code: "AUTH_VERIFY_FAILED" }, 503, origin);
  }
  const googleUser = user?.app_metadata?.provider === "google" ||
    (Array.isArray(user?.identities) && user.identities.some(x => x.provider === "google"));
  if (!user?.id || !googleUser) return reply({ error: "A Google account is required.", code: "GOOGLE_ONLY" }, 403, origin);
  if (!env.AI || typeof env.AI.run !== "function") {
    return reply({ error: "Cloudflare Workers AI is not connected to this deployment.", code: "AI_BINDING_NOT_CONFIGURED" }, 503, origin);
  }

  let body;
  try { body = await request.json(); } catch { return reply({ error: "Invalid JSON request." }, 400, origin); }
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt || prompt.length > 1800) return reply({ error: "Enter an image prompt (1–1800 characters)." }, 400, origin);
  const steps = Math.max(4, Math.min(8, Number.isInteger(body?.steps) ? body.steps : 4));

  // Primary provider: Cloudflare FLUX. Only fall back on provider failure.
  try {
    const result = await env.AI.run("@cf/black-forest-labs/flux-1-schnell", { prompt, steps });
    if (result?.image && typeof result.image === "string") {
      return reply({ image: result.image, mimeType: "image/jpeg", model: "FLUX.1 schnell", provider: "cloudflare", usage: result.usage || null }, 200, origin);
    }
    throw new Error("Cloudflare image model returned no image.");
  } catch (primaryError) {
    console.error("CreatorFlow FLUX generation failed; checking Gemini fallback:", primaryError);
  }

  // Secondary provider: Google Gemini image generation. The key is a server-side
  // Cloudflare secret (GEMINI_API_KEY), never exposed to the browser.
  if (typeof env.GEMINI_API_KEY === "string" && env.GEMINI_API_KEY.length > 10) {
    try {
      const geminiResponse = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": env.GEMINI_API_KEY
        },
        body: JSON.stringify({
          model: "gemini-3.1-flash-image",
          input: [{ type: "text", text: prompt }]
        })
      });
      const geminiData = await geminiResponse.json().catch(() => ({}));
      if (!geminiResponse.ok) {
        console.error("Gemini fallback failed:", geminiResponse.status, geminiData);
        return reply({ error: "The primary image service is unavailable and Gemini fallback returned an error.", code: "IMAGE_PROVIDERS_UNAVAILABLE" }, 502, origin);
      }
      let image = geminiData?.output_image?.data || "";
      let mimeType = geminiData?.output_image?.mime_type || "image/png";
      if (!image && Array.isArray(geminiData?.steps)) {
        for (const step of geminiData.steps) {
          for (const item of (step?.content || [])) {
            if (item?.type === "image" && typeof item.data === "string") {
              image = item.data;
              mimeType = item.mime_type || "image/png";
              break;
            }
          }
          if (image) break;
        }
      }
      if (!image) {
        return reply({ error: "Gemini completed without returning an image.", code: "GEMINI_NO_IMAGE" }, 502, origin);
      }
      return reply({ image, mimeType, model: "Gemini 3.1 Flash Image", provider: "google", usage: geminiData.usage || null }, 200, origin);
    } catch (error) {
      console.error("CreatorFlow Gemini fallback failed:", error);
      return reply({ error: "Both image providers are currently unavailable. Please try again later.", code: "IMAGE_PROVIDERS_UNAVAILABLE" }, 502, origin);
    }
  }

  return reply({
    error: "The primary image service is unavailable. Configure the GEMINI_API_KEY Cloudflare secret to enable automatic fallback.",
    code: "GEMINI_FALLBACK_NOT_CONFIGURED"
  }, 503, origin);
}
