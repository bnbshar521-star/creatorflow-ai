const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";
const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
import { runSelfHostedWhisper } from "../lib/whisper-runtime.js";

function cors(origin = "") {
  const allowed = origin === ALLOWED_ORIGIN ||
    /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGIN,
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Cache-Control": "no-store"
  };
}
function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...cors(origin), "Content-Type": "application/json; charset=utf-8" }
  });
}
function allowedOrigin(origin) {
  return !origin || origin === ALLOWED_ORIGIN ||
    /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
}
async function verifyGoogleUser(request) {
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token || token.length > 8192) return { error: "Sign in with Google first.", status: 401 };
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000)
    });
  } catch {
    return { error: "Could not verify your sign-in.", status: 503 };
  }
  if (!response.ok) return { error: "Your session is invalid or expired. Sign in again.", status: 401 };
  const user = await response.json().catch(() => null);
  const isGoogle = user?.app_metadata?.provider === "google" ||
    (Array.isArray(user?.identities) && user.identities.some((identity) => identity.provider === "google"));
  if (!user?.id || !isGoogle) return { error: "CreatorFlow accepts Google accounts only.", status: 403 };
  return { user };
}
function bytesToBase64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}
function isArabic(text) {
  return /[\u0600-\u06FF]/.test(text);
}
export async function onRequestOptions({ request }) {
  const origin = request.headers.get("Origin") || "";
  if (!allowedOrigin(origin)) return new Response(null, { status: 403, headers: cors(origin) });
  return new Response(null, { status: 204, headers: cors(origin) });
}
export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  if (!allowedOrigin(origin)) return json({ error: "Origin not allowed." }, 403, origin);
  const auth = await verifyGoogleUser(request);
  if (auth.error) return json({ error: auth.error, code: "AUTH_REQUIRED" }, auth.status, origin);
  if ((env.OSS_ONLY === "true" && !env.WHISPER_BASE_URL) || (!env.WHISPER_BASE_URL && env.SPEECH_AI_ENABLED !== "true")) {
    return json({
      error: "AI speech processing is disabled until the account owner explicitly enables metered usage. Use your browser's built-in voice feature for now.",
      code: "SPEECH_AI_DISABLED"
    }, 503, origin);
  }
  if (!env.WHISPER_BASE_URL && (!env.AI || typeof env.AI.run !== "function")) {
    return json({ error: "Cloudflare Workers AI is not connected to this deployment.", code: "AI_NOT_CONFIGURED" }, 503, origin);
  }

  const contentType = request.headers.get("Content-Type") || "";
  if (contentType.toLowerCase().includes("multipart/form-data")) {
    let form;
    try { form = await request.formData(); } catch {
      return json({ error: "Invalid audio upload." }, 400, origin);
    }
    const file = form.get("audio");
    if (!(file instanceof File) || !file.size) return json({ error: "Choose an audio recording first." }, 400, origin);
    if (file.size > MAX_AUDIO_BYTES) return json({ error: "Audio must be 5 MB or smaller.", code: "AUDIO_TOO_LARGE" }, 413, origin);
    const mime = String(file.type || "").toLowerCase();
    if (!/^audio\/(webm|ogg|wav|mpeg|mp3|mp4|m4a|aac|flac)(;|$)/.test(mime)) {
      return json({ error: "Use a supported audio format such as WebM, OGG, WAV, MP3 or M4A.", code: "AUDIO_TYPE_UNSUPPORTED" }, 415, origin);
    }
    const language = String(form.get("language") || "").slice(0, 12);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const result = env.WHISPER_BASE_URL
        ? await runSelfHostedWhisper(env, file, language)
        : await env.AI.run("@cf/openai/whisper-large-v3-turbo", {
            audio: bytesToBase64(bytes),
            task: "transcribe",
            ...(language ? { language } : {}),
            vad_filter: true
          });
      const transcript = String(result?.text || "").trim();
      if (!transcript) return json({ error: "No clear speech was detected. Try recording again.", code: "EMPTY_TRANSCRIPT" }, 422, origin);
      return json({
        text: transcript.slice(0, 12000),
        language: result?.transcription_info?.language || language || null,
        word_count: Number.isFinite(result?.word_count) ? result.word_count : null,
        segments: Array.isArray(result?.segments) ? result.segments.slice(0, 500) : [],
        provider: env.WHISPER_BASE_URL ? "Self-hosted Whisper" : "Cloudflare Workers AI Whisper"
      }, 200, origin);
    } catch (error) {
      console.error("CreatorFlow transcription failed:", error);
      return json({ error: "Audio transcription failed. Try a shorter recording or try again later.", code: "TRANSCRIPTION_FAILED" }, 502, origin);
    }
  }

  if (env.OSS_ONLY === "true") {
    return json({ error: "Text-to-speech is not connected to a self-hosted engine yet.", code: "OSS_TTS_NOT_CONFIGURED" }, 503, origin);
  }
  if (!env.AI || typeof env.AI.run !== "function") {
    return json({ error: "Speech synthesis is not configured. Self-hosted Arabic TTS will be added separately.", code: "TTS_NOT_CONFIGURED" }, 503, origin);
  }

  let body;
  try { body = await request.json(); } catch {
    return json({ error: "Invalid JSON request." }, 400, origin);
  }
  if (body?.action !== "synthesize") return json({ error: "Unsupported speech action." }, 400, origin);
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text || text.length > 1800) return json({ error: "Text must contain 1–1800 characters.", code: "TEXT_LENGTH_INVALID" }, 400, origin);
  if (isArabic(text)) {
    return json({
      error: "AI Arabic voice generation is not enabled yet. Use your device's Arabic voice for now.",
      code: "ARABIC_TTS_NOT_AVAILABLE"
    }, 422, origin);
  }
  try {
    const generated = await env.AI.run("@cf/deepgram/aura-2-en", {
      text,
      encoding: "mp3",
      speaker: "orion"
    });
    let audioBody = generated;
    if (generated instanceof Response) audioBody = generated.body;
    else if (generated && typeof generated === "object" && generated.audio instanceof ReadableStream) audioBody = generated.audio;
    else if (generated && typeof generated === "object" && typeof generated.audio === "string") {
      const binary = atob(generated.audio);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      audioBody = bytes;
    }
    if (!(audioBody instanceof ReadableStream) && !(audioBody instanceof Uint8Array) && !(audioBody instanceof ArrayBuffer)) {
      throw new Error("The speech model returned an unsupported audio payload.");
    }
    return new Response(audioBody, {
      status: 200,
      headers: {
        ...cors(origin),
        "Content-Type": "audio/mpeg",
        "Content-Disposition": 'inline; filename="creatorflow-speech.mp3"',
        "X-CreatorFlow-Provider": "Cloudflare Workers AI / Deepgram Aura-2"
      }
    });
  } catch (error) {
    console.error("CreatorFlow speech synthesis failed:", error);
    return json({ error: "AI speech generation is temporarily unavailable. Try again later.", code: "SPEECH_GENERATION_FAILED" }, 502, origin);
  }
}
