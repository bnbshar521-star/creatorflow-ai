import assert from "node:assert/strict";
import test from "node:test";
import { convertDocumentWithDocling } from "../functions/lib/docling-runtime.js";

test("Docling adapter uploads a document as multipart and requests Markdown", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, init) => {
    captured = { url, init, file: init.body.get("files"), format: init.body.get("to_formats"), ocr: init.body.get("do_ocr") };
    return new Response(JSON.stringify({ status: "success", document: { md_content: "# Extracted\nDocument text" }, processing_time: 1.2 }), { status: 200 });
  };
  try {
    const file = new File([new Uint8Array([1,2,3])], "report.pdf", { type: "application/pdf" });
    const result = await convertDocumentWithDocling({ DOCLING_BASE_URL: "https://docs.example.com", DOCLING_API_KEY: "secret" }, file);
    assert.equal(result.text, "# Extracted\nDocument text");
    assert.equal(result.status, "success");
    assert.equal(captured.url, "https://docs.example.com/v1/convert/file");
    assert.equal(captured.format, "md");
    assert.equal(captured.ocr, "true");
    assert.equal(captured.init.headers["X-Api-Key"], "secret");
    assert.equal(captured.init.redirect, "error");
  } finally { globalThis.fetch = originalFetch; }
});

test("Docling adapter requires HTTPS for remote endpoints", async () => {
  const file = new File([new Uint8Array([1])], "report.pdf", { type: "application/pdf" });
  await assert.rejects(() => convertDocumentWithDocling({ DOCLING_BASE_URL: "http://docs.example.com" }, file), /HTTPS/);
});

test("Docling adapter rejects empty extracted content", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ status: "success", document: { md_content: "" } }), { status: 200 });
  try {
    const file = new File([new Uint8Array([1])], "report.pdf", { type: "application/pdf" });
    await assert.rejects(() => convertDocumentWithDocling({ DOCLING_BASE_URL: "https://docs.example.com" }, file), /no extracted text/);
  } finally { globalThis.fetch = originalFetch; }
});

import { chunkDocumentText, summarizeChunkCoverage } from "../functions/lib/document-chunks.js";

test("document chunking covers long extracted text with overlap", () => {
  const source = "Section heading\\n\\nA detailed paragraph with facts. ".repeat(600).trim();
  const chunks = chunkDocumentText(source, { chunkSize: 3000, overlap: 250 });
  assert.ok(chunks.length > 1);
  assert.equal(chunks[0].start, 0);
  assert.equal(chunks.at(-1).end, source.length);
  for (let index = 1; index < chunks.length; index++) {
    assert.ok(chunks[index].start < chunks[index - 1].end);
    assert.ok(chunks[index].start > chunks[index - 1].start);
  }
  assert.equal(summarizeChunkCoverage(chunks, source).complete, true);
});

test("document chunker enforces bounded chunk sizes", () => {
  const chunks = chunkDocumentText("x".repeat(50000), { chunkSize: 999999, overlap: 999999 });
  assert.ok(chunks.every(chunk => chunk.characters <= 12000));
});
