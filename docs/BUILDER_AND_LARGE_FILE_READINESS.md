# Builder and Large-File Analysis — Implementation Status

## Website and application Builder

The existing `/api/build-plan` pipeline already:
- Authenticates Google users.
- Routes website and application requests to separate Durable Object agent bindings.
- Generates structured source files and validates paths, file sizes, and total output.
- Runs an independent quality-review agent over the generated source.
- Saves generated files through the authenticated project workspace flow in `workspace.js`.

The workspace currently provides a browser preview for HTML projects and ZIP export. The preview is a client-side sandbox, not a full backend runtime or production deployment.

Completed in this development pass: the Builder result now reports whether a recognizable entry point, package manifest, and test artifacts are present. A result without a recognizable entry point cannot be marked ready for review. This is static inspection only; it does not execute generated code.

Next Builder milestones:
1. Add resumable generation checkpoints and version history.
2. Deploy a separate isolated build/test runner and set `BUILDER_RUNNER_URL` plus `BUILDER_RUNNER_TOKEN` as Cloudflare Pages secrets. The Pages adapter now calls the runner contract only when configured; it never evaluates generated code inside Pages.
3. Only label a project tested after the external runner returns a validated pass result. Production deployment remains a separate, unimplemented approval step.

## Large-file analysis

Current limits remain intentionally unchanged:
- Document upload: 10 MB.
- Docling extracted text: 100,000 characters.
- Up to five attachments in one chat message.
- Self-hosted Docling is required; `DOCLING_BASE_URL` must be configured and reachable.

This change adds a reusable, bounded text chunker and coverage metadata to the Docling extraction response. A new chunk-analysis module can analyze excerpts in order, cap work per invocation, preserve completed chunk summaries, and resume when a caller supplies saved summaries. It reports the failed/next chunk and source character ranges. A new authenticated `/api/document-analysis` endpoint and owner-scoped `document_analysis_jobs` migration now provide a durable job record, per-chunk summaries, next-chunk checkpoints, a short processing lease, status polling, and user-triggered deletion. Each request processes at most one chunk so the client can resume with a later request. The chat attachment workflow now starts durable analysis for Docling-extracted documents, shows chunk progress in the pending assistant bubble, stores job IDs and included-summary checkpoints on the user message, and displays a **Continue document analysis** control when a job is paused or only partially processed. It adds completed chunk summaries to the model context; if durable analysis is unavailable, the extracted text is passed through as a compatibility fallback. The migration is committed but has **not** been applied to the live Supabase database, so durable analysis will remain unavailable until that schema is applied. Docling page/sheet/slide citations are not preserved, private object storage is not yet used, and the upload ceiling is unchanged.

Next large-file milestones:
1. Persist originals in private object storage using user-scoped upload authorization.
2. Extract with self-hosted Docling while preserving page/sheet/slide references.
3. Add a final synthesis step across saved chunk summaries so multi-part documents produce one coherent report.
4. Add visible job history and deletion/retention controls, plus cross-user isolation tests.
5. Increase upload limits only after storage, extraction, timeout, and load tests pass.

## Operational constraints

- Qwen and Docling require reachable self-hosted compute; open-source software does not provide free unlimited compute.
- Keep `OSS_ONLY=true`; do not silently fall back to a metered model provider.
- Generated code must not be executed inside a Pages request handler.
- Production remains unchanged until end-to-end tests pass.

## New endpoint and runner contract

- Start analysis: `POST /api/document-analysis` with `{ "action": "start", "name": "...", "text": "..." }`.
- Continue one chunk: `POST /api/document-analysis` with `{ "action": "continue", "jobId": "..." }`.
- Read progress: `GET /api/document-analysis?id=...`.
- Delete a user's job: `DELETE /api/document-analysis?id=...`.
- Every endpoint request requires a valid Google Supabase access token. Database RLS restricts rows to the owner.
- The migration must be applied to Supabase before this endpoint can work. It has deliberately not been applied to production in this development pass.
- Builder runner contract: `POST {BUILDER_RUNNER_URL}/v1/validate` with bearer token; the remote service must execute untrusted projects in a disposable, strongly isolated environment, deny network access by default, enforce CPU/memory/time/output limits, and return `{ status: "passed"|"failed", tests_passed, tests_failed, logs? }`.
- The adapter fails closed when the runner is absent or returns an invalid response. No runner service has been deployed, so current Builder results are not runtime-tested.
