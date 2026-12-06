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

This change adds a reusable, bounded text chunker and coverage metadata to the Docling extraction response. The chat attachment path retains the extracted text, while chunk metadata is available for a future job runner. This is groundwork only; it does **not** yet run separate model analysis for every chunk, persist job checkpoints, preserve page-level citations from Docling, or increase the upload ceiling.

Next large-file milestones:
1. Persist originals in private object storage using user-scoped upload authorization.
2. Extract with self-hosted Docling while preserving page/sheet/slide references.
3. Run resumable chunk-analysis jobs and synthesize their results.
4. Add per-user deletion, retention controls, and cross-user isolation tests.
5. Increase upload limits only after storage, extraction, timeout, and load tests pass.

## Operational constraints

- Qwen and Docling require reachable self-hosted compute; open-source software does not provide free unlimited compute.
- Keep `OSS_ONLY=true`; do not silently fall back to a metered model provider.
- Generated code must not be executed inside a Pages request handler.
- Production remains unchanged until end-to-end tests pass.
