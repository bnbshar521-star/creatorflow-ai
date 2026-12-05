import { hasComfyUI, runComfyUIImage } from "../lib/comfyui-runtime.js";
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
  let body;
  try { body = await request.json(); } catch { return reply({ error: "Invalid JSON request." }, 400, origin); }
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt || prompt.length > 1800) return reply({ error: "Enter an image prompt (1–1800 characters)." }, 400, origin);
  const steps = Math.max(4, Math.min(8, Number.isInteger(body?.steps) ? body.steps : 8));

  const failures = [];
  const asBase64 = bytes => {
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  };

  // Open-source primary provider: self-hosted ComfyUI.
  if (hasComfyUI(env)) {
    try {
      const generated = await runComfyUIImage(env, prompt);
      return reply(generated, 200, origin);
    } catch (e) {
      console.error("ComfyUI image provider failed:", e);
      failures.push("comfyui");
      if (env.OSS_ONLY === "true") {
        return reply({ error: "تعذّر توليد الصورة من خادم ComfyUI المفتوح المصدر. تحقق من إعدادات الخادم وسير العمل.", code: "COMFYUI_GENERATION_FAILED", attemptedProviders: failures }, 502, origin);
      }
    }
  }

  if (env.OSS_ONLY === "true") {
    return reply({ error: "وضع المصادر المفتوحة مفعّل، لكن ComfyUI غير مربوط بعد. اربط خادم الصور المفتوح المصدر أولاً.", code: "NO_OPEN_SOURCE_IMAGE_PROVIDER" }, 503, origin);
  }

  // Managed fallbacks remain available only when strict OSS_ONLY mode is disabled.
  // Provider 1: Cloudflare Workers AI.
  if (env.AI && typeof env.AI.run === "function") {
    try {
      const result = await env.AI.run("@cf/black-forest-labs/flux-1-schnell", { prompt, steps });
      if (result?.image && typeof result.image === "string") {
        return reply({ image: result.image, mimeType: "image/jpeg", model: "FLUX.1 schnell", provider: "cloudflare", usage: result.usage || null }, 200, origin);
      }
      throw new Error("No image returned");
    } catch (e) {
      console.error("Cloudflare image provider failed:", e);
      failures.push("cloudflare");
    }
  }

  // Provider 2: Google Gemini image generation via the documented generateContent API.
  if (env.GEMINI_API_KEY) {
    try {
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image:generateContent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { responseModalities: ["TEXT", "IMAGE"] }
        })
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error("Gemini HTTP " + r.status);
      const parts = data?.candidates?.flatMap(c => c?.content?.parts || []) || [];
      const generated = parts.find(p => p?.inlineData?.data || p?.inline_data?.data);
      const image = generated?.inlineData?.data || generated?.inline_data?.data;
      const mimeType = generated?.inlineData?.mimeType || generated?.inline_data?.mime_type || "image/png";
      if (!image) throw new Error("Gemini returned no image");
      return reply({ image, mimeType, model: "Gemini 3.1 Flash Image", provider: "google" }, 200, origin);
    } catch (e) {
      console.error("Gemini image provider failed:", e);
      failures.push("google");
    }
  }

  // Provider 3: fal.ai hosted FLUX endpoint.
  if (env.FAL_KEY) {
    try {
      const r = await fetch("https://fal.run/fal-ai/flux/schnell", {
        method: "POST",
        headers: { "Authorization": "Key " + env.FAL_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, image_size: "landscape_4_3", num_inference_steps: steps, num_images: 1 })
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error("fal HTTP " + r.status);
      const url = data?.images?.[0]?.url;
      if (!url) throw new Error("fal returned no image URL");
      const imageResponse = await fetch(url);
      if (!imageResponse.ok) throw new Error("Could not retrieve fal image");
      const bytes = new Uint8Array(await imageResponse.arrayBuffer());
      return reply({ image: asBase64(bytes), mimeType: imageResponse.headers.get("content-type") || "image/jpeg", model: "FLUX Schnell via fal", provider: "fal" }, 200, origin);
    } catch (e) {
      console.error("fal image provider failed:", e);
      failures.push("fal");
    }
  }

  // Provider 4: Stability AI Core.
  if (env.STABILITY_API_KEY) {
    try {
      const form = new FormData();
      form.set("prompt", prompt);
      form.set("output_format", "png");
      const r = await fetch("https://api.stability.ai/v2beta/stable-image/generate/core", {
        method: "POST",
        headers: { "Authorization": "Bearer " + env.STABILITY_API_KEY, "Accept": "image/*" },
        body: form
      });
      if (!r.ok) throw new Error("Stability HTTP " + r.status);
      const bytes = new Uint8Array(await r.arrayBuffer());
      return reply({ image: asBase64(bytes), mimeType: r.headers.get("content-type") || "image/png", model: "Stable Image Core", provider: "stability" }, 200, origin);
    } catch (e) {
      console.error("Stability image provider failed:", e);
      failures.push("stability");
    }
  }

  const configured = ["cloudflare", "google", "fal", "stability"].filter(p =>
    p === "cloudflare" ? !!env.AI : p === "google" ? !!env.GEMINI_API_KEY : p === "fal" ? !!env.FAL_KEY : !!env.STABILITY_API_KEY
  );
  return reply({
    error: configured.length
      ? "All configured image providers failed. Please try again later."
      : "No image provider is configured. Connect at least one provider secret in Cloudflare Pages.",
    code: configured.length ? "IMAGE_PROVIDERS_UNAVAILABLE" : "NO_IMAGE_PROVIDER_CONFIGURED",
    attemptedProviders: failures
  }, configured.length ? 502 : 503, origin);
}
