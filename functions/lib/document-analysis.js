import { chunkDocumentText, summarizeChunkCoverage } from "./document-chunks.js";
import { runTextModel } from "./open-source-runtime.js";

const MAX_ANALYZED_CHUNKS = 12;
const MAX_SUMMARY_CHARS = 2400;

function normalizeSummary(value) {
  if (typeof value === "string") return value.trim().slice(0, MAX_SUMMARY_CHARS);
  if (typeof value?.response === "string") return value.response.trim().slice(0, MAX_SUMMARY_CHARS);
  if (typeof value?.response?.response === "string") return value.response.response.trim().slice(0, MAX_SUMMARY_CHARS);
  return "";
}

/**
 * Analyze bounded document chunks in order. completedChunks can be supplied by
 * a future durable job store to resume without repeating successful chunks.
 * This function itself does not persist progress or retain the source document.
 */
export async function analyzeDocumentChunks(text, options = {}) {
  const chunks = chunkDocumentText(text, options.chunking);
  const maxChunks = Math.max(1, Math.min(MAX_ANALYZED_CHUNKS, Number(options.maxChunks) || MAX_ANALYZED_CHUNKS));
  const completed = new Map();
  for (const item of Array.isArray(options.completedChunks) ? options.completedChunks : []) {
    if (Number.isInteger(item?.index) && item.index >= 0 && item.index < chunks.length &&
        typeof item.summary === "string" && item.summary.trim()) {
      completed.set(item.index, {
        index: item.index,
        start: chunks[item.index].start,
        end: chunks[item.index].end,
        summary: item.summary.trim().slice(0, MAX_SUMMARY_CHARS)
      });
    }
  }
  const analyzeChunk = options.analyzeChunk;
  if (typeof analyzeChunk !== "function") throw new Error("A chunk analysis function is required.");

  let processedThisRun = 0;
  let failedIndex = null;
  for (const chunk of chunks) {
    if (completed.has(chunk.index)) continue;
    if (processedThisRun >= maxChunks) break;
    try {
      const summary = normalizeSummary(await analyzeChunk(chunk, {
        chunkCount: chunks.length,
        previousSummary: [...completed.values()].slice(-2).map(item => item.summary).join("\n").slice(0, 1800)
      }));
      if (!summary) throw new Error("The analysis model returned an empty chunk summary.");
      completed.set(chunk.index, { index: chunk.index, start: chunk.start, end: chunk.end, summary });
      processedThisRun += 1;
    } catch (error) {
      failedIndex = chunk.index;
      break;
    }
  }
  const results = [...completed.values()].sort((a, b) => a.index - b.index);
  const nextChunkIndex = chunks.findIndex(chunk => !completed.has(chunk.index));
  return {
    status: failedIndex !== null ? "paused_error" : nextChunkIndex === -1 ? "completed" : "paused_limit",
    coverage: summarizeChunkCoverage(chunks, String(text || "").replace(/\r\n?/g, "\n").trim()),
    total_chunks: chunks.length,
    completed_chunks: results.length,
    next_chunk_index: nextChunkIndex === -1 ? null : (failedIndex ?? nextChunkIndex),
    failed_chunk_index: failedIndex,
    results
  };
}

export async function runDocumentChunkAnalysis(env, text, options = {}) {
  return analyzeDocumentChunks(text, {
    ...options,
    analyzeChunk: async (chunk, context) => {
      const result = await runTextModel(env, {
        temperature: 0.15,
        max_tokens: 700,
        messages: [
          {
            role: "system",
            content: "You are CreatorFlow's document analyst. Analyze only the supplied excerpt. Extract key facts, decisions, figures, risks, and unresolved questions. Do not invent missing details. Cite the excerpt as [Chunk N]. If a fact is uncertain or context is missing, say so."
          },
          {
            role: "user",
            content: [
              `Document excerpt [Chunk ${chunk.index + 1} of ${context.chunkCount}], characters ${chunk.start}-${chunk.end}:`,
              chunk.content,
              context.previousSummary ? `Prior excerpt notes for continuity (not new evidence):\n${context.previousSummary}` : ""
            ].filter(Boolean).join("\n\n")
          }
        ]
      });
      return result;
    }
  });
}
