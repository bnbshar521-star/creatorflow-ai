# Builder and Large-File Analysis Readiness

This document defines the next implementation slice for CreatorFlow AI. It is a technical plan, not a claim that these capabilities are already live.

## 1. Website and application generation

### Existing foundations
- Authenticated `/api/build-plan` endpoint.
- Separate Website Builder and App Builder Durable Object bindings.
- Architect and quality-review agents.
- Generated source files returned as structured data.
- Workspace persistence and ZIP export endpoints.
- Strict open-source inference adapter.

### Required production workflow
1. Convert the request into a bounded blueprint (requirements, pages, data model, API routes, auth roles, and acceptance criteria).
2. Generate a runnable vertical slice first; then continue in checkpoints rather than asking one model response to emit an entire large application.
3. Validate every generated path and reject secrets, traversal paths, duplicate files, and oversized output.
4. Save each checkpoint to the user's workspace and preserve a version history.
5. Run static checks and available tests in an isolated build runner; do not execute generated code inside the Pages request handler.
6. Produce a preview URL only after a successful build. Keep deployment as a separate, explicit action.
7. Return a truthful build report: generated, saved, tested, previewed, and deployed are distinct states.

### Acceptance tests
- Website request returns a complete responsive HTML/CSS/JS project.
- Application request returns frontend, server endpoints, schema/migrations, auth/authorization checks, and tests.
- A failed generation can resume from the last saved checkpoint.
- A generated project cannot read platform secrets or write outside its isolated workspace.
- No success status is returned when required files are missing or tests fail.

## 2. Large-file analysis

### Existing foundations and current limits
- `/api/extract-file` authenticates Google users and delegates PDF, DOCX, XLSX, PPTX, RTF, ODT, and ODS extraction to self-hosted Docling.
- The current upload limit is 10 MB.
- Extracted document text is capped at 100,000 characters.
- The current File Analysis Agent accepts bounded text input; the chat path is not a safe way to submit arbitrarily large extracted documents.
- Docling is not available until `DOCLING_BASE_URL` points to a reachable self-hosted service.

### Required scalable workflow
1. Upload large originals directly to private object storage using short-lived, user-scoped upload authorization. Do not hold large binaries in a chat request.
2. Validate MIME type, extension, actual file signature where possible, size, ownership, and malware-scan status.
3. Extract text and tables with self-hosted Docling; retain page/sheet/slide references and OCR metadata.
4. Normalize the extraction and split it into overlapping chunks (target 8,000–10,000 characters per chunk) while preserving page, sheet, table, and heading boundaries.
5. Store chunks and metadata under the authenticated user's document ID. Never make the bucket public.
6. Analyze chunks in bounded jobs with resumable checkpoints; synthesize chunk findings into a document-level report.
7. For questions about the document, retrieve only relevant chunks and include page/sheet references. Clearly report extraction gaps and truncation.
8. Apply retention controls and let users delete originals, extracted text, chunks, and derived summaries together.

### Safe rollout targets (not current guarantees)
- First milestone: 25 MB documents after the upload/storage path is tested.
- Next milestone: larger files using direct-to-object-storage uploads and asynchronous jobs; set the ceiling from the chosen storage and Docling host limits rather than guessing.
- Support PDF, DOCX, XLSX, PPTX, CSV, TXT, Markdown, and JSON with format-specific extraction and table preservation.
- Never claim that a whole file was reviewed if only a subset of chunks was processed.

### Acceptance tests
- Multi-page PDF with scanned pages: OCR text retains page references.
- Large XLSX: sheet names, headers, row ranges, and formulas/values are distinguished.
- PPTX: slide boundaries and speaker notes (when present) are preserved.
- A document exceeding the configured limit is rejected before processing with a clear message.
- A failed chunk job resumes without duplicating completed work.
- Cross-user document access is denied at both API and storage layers.
- Reports show processed/total chunks and explicit coverage limitations.

## 3. Runtime and cost constraints

- The self-hosted Qwen and Docling services require an always-on computer or server with sufficient RAM/CPU/GPU, disk, network, and power.
- Open-source software does not mean zero compute cost or unlimited throughput.
- Keep `OSS_ONLY=true` and do not silently fall back to a metered provider.
- Do not raise upload limits until the full upload, extraction, chunking, storage, timeout, and deletion path passes end-to-end tests.

## 4. Rollout order

1. Make the self-hosted inference gateway reachable and verify a real Qwen response.
2. Finish Builder checkpoint saving and isolated build/test/preview.
3. Connect private storage and self-hosted Docling.
4. Implement chunked, resumable large-document analysis.
5. Run security, load, and end-to-end tests before changing production.
