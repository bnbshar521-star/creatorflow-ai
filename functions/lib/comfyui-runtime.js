import { normalizeServiceBaseUrl } from "./open-source-runtime.js";

export function hasComfyUI(env = {}) {
  return !!env.COMFYUI_BASE_URL && !!env.COMFYUI_WORKFLOW_JSON;
}

export function prepareComfyWorkflow(rawWorkflow, prompt) {
  const parsed = typeof rawWorkflow === "string" ? JSON.parse(rawWorkflow) : rawWorkflow;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("ComfyUI workflow must be a JSON object.");
  let replaced = false;
  const visit = (value) => {
    if (typeof value === "string") {
      if (value.includes("{{PROMPT}}")) replaced = true;
      return value.replaceAll("{{PROMPT}}", prompt);
    }
    if (Array.isArray(value)) return value.map(visit);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, visit(item)]));
    return value;
  };
  const workflow = visit(parsed);
  if (!replaced) throw new Error("ComfyUI workflow must contain the {{PROMPT}} placeholder.");
  return workflow;
}

function toBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export async function runComfyUIImage(env, prompt) {
  const baseUrl = normalizeServiceBaseUrl(env.COMFYUI_BASE_URL);
  const workflow = prepareComfyWorkflow(env.COMFYUI_WORKFLOW_JSON, prompt);
  const headers = { "Content-Type": "application/json", "Accept": "application/json" };
  if (env.COMFYUI_API_TOKEN) headers.Authorization = `Bearer ${env.COMFYUI_API_TOKEN}`;
  if (env.COMFYUI_ACCESS_CLIENT_ID && env.COMFYUI_ACCESS_CLIENT_SECRET) {
    headers["CF-Access-Client-Id"] = env.COMFYUI_ACCESS_CLIENT_ID;
    headers["CF-Access-Client-Secret"] = env.COMFYUI_ACCESS_CLIENT_SECRET;
  }
  const queued = await fetch(`${baseUrl}/prompt`, { method: "POST", headers, body: JSON.stringify({ prompt: workflow }), signal: AbortSignal.timeout(15000) });
  const queuedData = await queued.json().catch(() => ({}));
  if (!queued.ok || !queuedData.prompt_id) throw new Error(`ComfyUI queue failed (${queued.status}).`);
  const promptId = String(queuedData.prompt_id);
  let imageMeta = null;
  for (let attempt = 0; attempt < 35; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 1000));
    const historyResponse = await fetch(`${baseUrl}/history/${encodeURIComponent(promptId)}`, { headers, signal: AbortSignal.timeout(10000) });
    if (!historyResponse.ok) continue;
    const history = await historyResponse.json().catch(() => ({}));
    const outputs = history?.[promptId]?.outputs || {};
    for (const node of Object.values(outputs)) {
      if (Array.isArray(node?.images) && node.images.length) { imageMeta = node.images[0]; break; }
    }
    if (imageMeta) break;
  }
  if (!imageMeta?.filename) throw new Error("ComfyUI did not return an image before the execution timeout.");
  const imageUrl = new URL(`${baseUrl}/view`);
  imageUrl.searchParams.set("filename", imageMeta.filename);
  imageUrl.searchParams.set("subfolder", imageMeta.subfolder || "");
  imageUrl.searchParams.set("type", imageMeta.type || "output");
  const imageResponse = await fetch(imageUrl.toString(), { headers, signal: AbortSignal.timeout(20000) });
  if (!imageResponse.ok) throw new Error(`ComfyUI image download failed (${imageResponse.status}).`);
  const bytes = new Uint8Array(await imageResponse.arrayBuffer());
  if (!bytes.length || bytes.length > 12 * 1024 * 1024) throw new Error("ComfyUI image is empty or exceeds the 12 MB response limit.");
  return { image: toBase64(bytes), mimeType: imageResponse.headers.get("content-type") || "image/png", model: "ComfyUI self-hosted workflow", provider: "comfyui", promptId };
}