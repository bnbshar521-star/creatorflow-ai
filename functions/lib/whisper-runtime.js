import { normalizeServiceBaseUrl } from "./open-source-runtime.js";

export async function runSelfHostedWhisper(env, file, language = "") {
  if (!env.WHISPER_BASE_URL) throw new Error("WHISPER_BASE_URL is not configured.");
  const baseUrl = normalizeServiceBaseUrl(env.WHISPER_BASE_URL);
  const form = new FormData();
  form.set("file", file, file.name || "creatorflow-audio.webm");
  form.set("model", env.WHISPER_MODEL || "whisper-1");
  if (language) form.set("language", language);
  const headers = { Accept: "application/json" };
  if (env.WHISPER_API_KEY) headers.Authorization = `Bearer ${env.WHISPER_API_KEY}`;
  const response = await fetch(`${baseUrl}/v1/audio/transcriptions`, {
    method: "POST", headers, body: form, redirect: "error", signal: AbortSignal.timeout(90000)
  });
  const raw = await response.text();
  if (raw.length > 1_000_000) throw new Error("Whisper response exceeded the 1 MB limit.");
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error("Whisper returned invalid JSON."); }
  if (!response.ok) throw new Error(`Self-hosted Whisper request failed (${response.status}).`);
  if (typeof data?.text !== "string" || !data.text.trim()) throw new Error("Whisper returned an empty transcript.");
  return { text: data.text, language: data.language || language || null, provider: "self-hosted-whisper" };
}
