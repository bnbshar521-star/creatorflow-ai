// Bounded document chunking for resumable, page-aware analysis workflows.
// This helper does not itself call a model or persist jobs.
export const DEFAULT_CHUNK_SIZE = 9000;
export const DEFAULT_CHUNK_OVERLAP = 600;

export function chunkDocumentText(value, options = {}) {
  const text = String(value || "").replace(/\r\n?/g, "\n").trim();
  const chunkSize = Math.max(1000, Math.min(12000, Number(options.chunkSize) || DEFAULT_CHUNK_SIZE));
  const overlap = Math.max(0, Math.min(Math.floor(chunkSize / 4), Number(options.overlap) || DEFAULT_CHUNK_OVERLAP));
  if (!text) return [];
  const chunks = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + chunkSize);
    if (end < text.length) {
      const floor = start + Math.floor(chunkSize * 0.65);
      const boundary = Math.max(
        text.lastIndexOf("\n\n", end),
        text.lastIndexOf("\n", end),
        text.lastIndexOf(". ", end)
      );
      if (boundary > floor) end = boundary + (text[boundary] === "." ? 1 : 0);
    }
    const content = text.slice(start, end).trim();
    if (content) chunks.push({
      index: chunks.length,
      start,
      end,
      characters: content.length,
      content
    });
    if (end >= text.length) break;
    const next = Math.max(start + 1, end - overlap);
    start = next;
  }
  return chunks;
}

export function summarizeChunkCoverage(chunks, originalText) {
  const totalCharacters = String(originalText || "").length;
  return {
    chunk_count: Array.isArray(chunks) ? chunks.length : 0,
    total_characters: totalCharacters,
    chunk_size: DEFAULT_CHUNK_SIZE,
    overlap: DEFAULT_CHUNK_OVERLAP,
    complete: Array.isArray(chunks) && chunks.length > 0 &&
      chunks[0].start === 0 && chunks[chunks.length - 1].end === totalCharacters
  };
}
