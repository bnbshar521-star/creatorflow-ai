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
2. Add an isolated build/test runner for projects that require package installation or server execution.
3. Only label a project tested or deployable after those steps actually pass.

## Large-file analysis

Current limits remain intentionally unchanged:
- Document upload: 10 MB.
- Docling extracted text: 100,000 characters.
- Up to five attachments in one chat message.
- Self-hosted Docling is required; `DOCLING_BASE_URL` must be configured and reachable.

This change adds a reusable, bounded text chunker and coverage metadata to the Docling extraction response. A new chunk-analysis module can analyze excerpts in order, cap work per invocation, preserve completed chunk summaries, and resume when a caller supplies saved summaries. It reports the failed/next chunk and source character ranges. This is still a library capability only: no endpoint or durable database currently stores checkpoints, the chat attachment path does not yet invoke it, Docling page/sheet/slide citations are not preserved, and the upload ceiling is unchanged.

Next large-file milestones:
1. Persist originals in private object storage using user-scoped upload authorization.
2. Extract with self-hosted Docling while preserving page/sheet/slide references.
3. Wire the chunk-analysis library into a durable job runner, persist checkpoints/results, and synthesize completed chunk summaries.
4. Add per-user deletion, retention controls, and cross-user isolation tests.
5. Increase upload limits only after storage, extraction, timeout, and load tests pass.

## Operational constraints

- Qwen and Docling require reachable self-hosted compute; open-source software does not provide free unlimited compute.
- Keep `OSS_ONLY=true`; do not silently fall back to a metered model provider.
- Generated code must not be executed inside a Pages request handler.
- Production remains unchanged until end-to-end tests pass.
