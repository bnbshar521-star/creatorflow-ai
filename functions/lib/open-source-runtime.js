// CreatorFlow AI — self-hosted open-source text inference adapter.
const DEFAULT_CLOUDFLARE_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const DEFAULT_OLLAMA_MODEL = "qwen3:8b";

export function normalizeServiceBaseUrl(value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("Service URL is not configured.");
  const url = new URL(value.trim());
  const local = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) throw new Error("Self-hosted services must use HTTPS (HTTP is allowed only for localhost).");
  if (url.username || url.password || url.search || url.hash) throw new Error("Service URL must not contain credentials, query parameters, or fragments.");
  return url.toString().replace(/\/+$/, "");
}

export function hasTextModel(env = {}) {
  if (env.OLLAMA_BASE_URL) return true;
  return env.OSS_ONLY !== "true" && !!env.AI && typeof env.AI.run === "function";
}

export function getTextModelName(env = {}) {
  if (env.OLLAMA_BASE_URL) return env.OLLAMA_MODEL || DEFAULT_OLLAMA_MODEL;
  return env.CF_TEXT_MODEL || DEFAULT_CLOUDFLARE_MODEL;
}

export async function runTextModel(env, options) {
  if (env.OLLAMA_BASE_URL) {
    const baseUrl = normalizeServiceBaseUrl(env.OLLAMA_BASE_URL);
    const model = getTextModelName(env);
    const headers = { "Content-Type": "application/json", "Accept": "application/json" };
    if (env.OLLAMA_API_KEY) headers.Authorization = `Bearer ${env.OLLAMA_API_KEY}`;
    const requestedContext = Number.parseInt(env.OLLAMA_NUM_CTX || "16384", 10);
    const numCtx = Number.isInteger(requestedContext) && requestedContext >= 4096
      ? Math.min(requestedContext, 131072)
      : 16384;
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST", headers,
      body: JSON.stringify({
        model,
        messages: options.messages,
        stream: false,
        think: false,
        options: {
          temperature: options.temperature ?? 0.25,
          num_predict: options.max_tokens ?? 1600,
          num_ctx: numCtx
        }
      }),
      signal: AbortSignal.timeout(180000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`Ollama request failed (${response.status}).`);
    const content = data?.message?.content;
    if (typeof content !== "string" || !content.trim()) throw new Error("Ollama returned an empty response.");
    return { response: content, provider: "ollama", model };
  }
  if (env.OSS_ONLY === "true") throw new Error("OSS_ONLY is enabled, but OLLAMA_BASE_URL is not configured.");
  if (env.AI && typeof env.AI.run === "function") return env.AI.run(env.CF_TEXT_MODEL || DEFAULT_CLOUDFLARE_MODEL, options);
  throw new Error("No text inference provider is configured.");
}