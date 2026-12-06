import assert from "node:assert/strict";
import test from "node:test";
import { analyzeDocumentChunks } from "../functions/lib/document-analysis.js";

test("document analysis processes chunks in order and reports complete coverage", async () => {
  const seen = [];
  const text = "A useful sentence with evidence.\n\n".repeat(900);
  const result = await analyzeDocumentChunks(text, {
    chunking: { chunkSize: 3000, overlap: 200 },
    analyzeChunk: async chunk => { seen.push(chunk.index); return `Summary ${chunk.index}`; }
  });
  assert.equal(result.status, "completed");
  assert.deepEqual(seen, [...seen].sort((a, b) => a - b));
  assert.equal(result.completed_chunks, result.total_chunks);
  assert.equal(result.next_chunk_index, null);
  assert.ok(result.coverage.complete);
});

test("document analysis pauses at its per-run chunk limit and resumes from completed chunks", async () => {
  const text = "A long document section. ".repeat(1800);
  const settings = { chunking: { chunkSize: 3000, overlap: 200 }, maxChunks: 2 };
  const first = await analyzeDocumentChunks(text, {
    ...settings,
    analyzeChunk: async chunk => `Summary ${chunk.index}`
  });
  assert.equal(first.status, "paused_limit");
  assert.equal(first.completed_chunks, 2);
  const resumed = await analyzeDocumentChunks(text, {
    ...settings,
    completedChunks: first.results,
    analyzeChunk: async chunk => `Summary ${chunk.index}`
  });
  assert.equal(resumed.completed_chunks, 4);
  assert.equal(resumed.next_chunk_index, 4);
});

test("document analysis preserves completed work after a chunk failure", async () => {
  const text = "Section content. ".repeat(1000);
  const result = await analyzeDocumentChunks(text, {
    chunking: { chunkSize: 2500, overlap: 100 },
    analyzeChunk: async chunk => {
      if (chunk.index === 1) throw new Error("temporary failure");
      return "Saved summary";
    }
  });
  assert.equal(result.status, "paused_error");
  assert.equal(result.completed_chunks, 1);
  assert.equal(result.failed_chunk_index, 1);
  assert.equal(result.next_chunk_index, 1);
});

test("document analysis rejects missing model callback", async () => {
  await assert.rejects(() => analyzeDocumentChunks("text"), /analysis function is required/);
});
