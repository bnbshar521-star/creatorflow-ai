import test from "node:test";
import assert from "node:assert/strict";
import { chunkDocumentText, summarizeChunkCoverage } from "./document-chunks.js";

test("empty input returns no chunks", () => {
  assert.deepEqual(chunkDocumentText("   "), []);
});

test("chunks cover the complete source and retain overlap", () => {
  const source = ("Section heading\n\nA detailed paragraph with facts. ".repeat(600));
  const chunks = chunkDocumentText(source, { chunkSize: 3000, overlap: 250 });
  assert.ok(chunks.length > 1);
  assert.equal(chunks[0].start, 0);
  assert.equal(chunks.at(-1).end, source.trim().length);
  for (let i = 1; i < chunks.length; i++) {
    assert.ok(chunks[i].start < chunks[i - 1].end);
    assert.ok(chunks[i].start > chunks[i - 1].start);
  }
  assert.equal(summarizeChunkCoverage(chunks, source.trim()).complete, true);
});

test("chunk limits are bounded", () => {
  const chunks = chunkDocumentText("x".repeat(50000), { chunkSize: 999999, overlap: 999999 });
  assert.ok(chunks.every(chunk => chunk.characters <= 12000));
});
