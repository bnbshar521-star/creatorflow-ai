// Self-hosted Ollama adapter for CreatorFlow specialist Durable Objects.
// OSS_ONLY=true is fail-closed: never fall back to managed inference.
export function normalizeOllamaUrl(value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("OLLAMA_BASE_URL is not configured.");
  const url = new URL(value.trim());
  const local = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) throw new Error("Ollama endpoint must use HTTPS (HTTP is allowed only for localhost development).");
  if (url.username || url.password || url.search || url.hash) throw new Error("Ollama endpoint URL must not contain credentials, query parameters, or fragments.");
  return url.toString().replace(/\\/+$/, "");
}

export async function runAgentTextModel(env, options) {
  if (env.OLLAMA_BASE_URL) {
    const baseUrl = normalizeOllamaUrl(env.OLLAMA_BASE_URL);
    const headers = { "Content-Type": "application/json", "Accept": "application/json" };
    if (env.OLLAMA_API_KEY) headers.Authorization = `Bearer ${env.OLLAMA_API_KEY}`;
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST", headers, redirect: "error",
      body: JSON.stringify({
        model: env.OLLAMA_MODEL || "qwen3:8b",
        messages: options.messages,
        stream: false,
        options: { temperature: options.temperature ?? 0.1, num_predict: options.max_tokens ?? 1200 }
      }),
      signal: AbortSignal.timeout(90000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`Ollama request failed (${response.status}).`);
    const content = data?.message?.content;
    if (typeof content !== "string" || !content.trim()) throw new Error("Ollama returned an empty specialist response.");
    return { response: content, provider: "ollama", model: env.OLLAMA_MODEL || "qwen3:8b" };
  }
  if (env.OSS_ONLY === "true") throw new Error("OSS_ONLY is enabled, but the specialist Ollama endpoint is not configured.");
  if (env.AI && typeof env.AI.run === "function") return env.AI.run("@cf/google/gemma-4-26b-a4b-it", options);
  throw new Error("No specialist text inference provider is configured.");
}
