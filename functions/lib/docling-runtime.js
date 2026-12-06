import { normalizeServiceBaseUrl } from "./open-source-runtime.js";
import { chunkDocumentText, summarizeChunkCoverage } from "./document-chunks.js";

const MAX_RESULT_CHARS = 100_000;

export async function convertDocumentWithDocling(env, file) {
  if (!env.DOCLING_BASE_URL) throw new Error("DOCLING_BASE_URL is not configured.");
  const baseUrl = normalizeServiceBaseUrl(env.DOCLING_BASE_URL);
  const form = new FormData();
  form.set("files", file, file.name || "creatorflow-document");
  form.set("to_formats", "md");
  form.set("do_ocr", "true");
  const headers = { Accept: "application/json" };
  if (env.DOCLING_API_KEY) headers["X-Api-Key"] = env.DOCLING_API_KEY;
  const response = await fetch(`${baseUrl}/v1/convert/file`, {
    method: "POST", headers, body: form, redirect: "error", signal: AbortSignal.timeout(120000)
  });
  const raw = await response.text();
  if (raw.length > 2_000_000) throw new Error("Docling response exceeded the 2 MB limit.");
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error("Docling returned invalid JSON."); }
  if (!response.ok) throw new Error(`Docling conversion failed (${response.status}).`);
  if (data?.status && !["success", "partial_success"].includes(data.status)) throw new Error("Docling could not extract readable content from this document.");
  const text = String(data?.document?.md_content || data?.document?.text_content || "").trim();
  if (!text) throw new Error("Docling returned no extracted text.");
  const boundedText = text.slice(0, MAX_RESULT_CHARS);
  const chunks = chunkDocumentText(boundedText);
  return {
    text: boundedText,
    chunks: chunks.map(({ index, start, end, characters }) => ({ index, start, end, characters })),
    coverage: summarizeChunkCoverage(chunks, boundedText),
    status: data.status || "success",
    processingTime: data.processing_time ?? null
  };
}
