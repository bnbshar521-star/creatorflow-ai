# Builder and Large-File Analysis — Implementation Status

## Current deployment policy

- Production remains on `main`; this branch is preview-only until acceptance testing is complete.
- Preview uses `OSS_ONLY=true`. It must not silently fall back to a managed or metered inference provider.
- The preview chat currently exposes the browser-local open-weight Qwen2.5 0.5B model only. It is experimental and text-chat only; first use downloads model files to the visitor's device.
- The server-side Qwen 3 8B runtime is not connected: `OLLAMA_BASE_URL` is not configured. A reachable, always-on self-hosted host is required for server-side chat, specialist agents, document chunk analysis, and Builder generation.
- Self-hosted Docling is not connected: `DOCLING_BASE_URL` is not configured. PDF, DOCX, XLSX, PPTX, RTF, ODT and ODS extraction therefore cannot complete in this preview.
- The isolated Builder runner adapter exists and fails closed, but no runner service is deployed or configured with `BUILDER_RUNNER_URL` and `BUILDER_RUNNER_TOKEN`. Static checks are not execution tests.

## Website and application Builder

The existing `/api/build-plan` pipeline:
- Authenticates Google users.
- Routes website and application requests to separate Durable Object agent bindings.
- Generates structured source files and validates paths, file sizes, and total output.
- Runs an independent quality-review agent over the generated source.
- Checks for a recognizable entry point, package manifest, and test artifacts.
- Calls the external isolated-runner adapter only when configured.

The workspace saves generated project files, provides a browser preview for HTML projects, and supports ZIP export. The preview is a client-side sandbox, not a full backend runtime or production deployment.

A result without a recognizable entry point cannot be marked ready for review. This is static inspection only. The Builder is not operational in strict OSS preview until the self-hosted Qwen endpoint and specialist readiness are configured. The isolated runner must also be deployed before generated projects can be honestly labelled runtime-tested.

## Large-file analysis

Current limits remain intentionally unchanged:
- Document upload: 10 MB.
- Docling extracted text: 100,000 characters.
- Up to five attachments in one chat message.
- Self-hosted Docling is required for PDF, DOCX, XLSX, PPTX, RTF, ODT and ODS extraction.

Implemented:
- Bounded text chunking with coverage metadata.
- Ordered chunk analysis with resumable checkpoints.
- Authenticated `/api/document-analysis` start, continue, status, and delete actions.
- Per-user ownership enforced by Supabase Row Level Security.
- The chat attachment workflow starts durable analysis for extracted documents, shows progress, stores job references, and exposes a continue control for paused jobs.
- If durable analysis cannot run, the chat keeps the extracted-text compatibility path where available.

Database status:
- Migration `20261206201500_create_document_analysis_jobs.sql` was applied to the live CreatorFlow Supabase project on 2026-12-06.
- Verified table: `public.document_analysis_jobs`.
- Verified: 14 columns, RLS enabled, four owner-scoped policies, and migration history entry `20261206201815`.
- The table was empty at verification time.
- The schema is ready, but the feature is not end-to-end operational until Docling and the self-hosted Qwen model are reachable.

Remaining document milestones:
1. Connect self-hosted Docling and test representative supported formats.
2. Connect the self-hosted Qwen model and test chunk analysis, pause, resume, and final synthesis.
3. Preserve page, sheet, and slide citations during extraction.
4. Add private object storage for original files, visible job history, and retention controls.
5. Add cross-user isolation and load tests before increasing limits.

## Open-source runtime setup

The self-hosted runtime package is in `self-hosted/`:
- Ollama gateway with bearer-token authentication.
- Docker Compose for Ollama and Qwen 3 8B.
- Setup notes for a secure HTTPS Cloudflare Tunnel endpoint.

Required Pages secrets/variables after a host is available:
- `OLLAMA_BASE_URL`
- `OLLAMA_API_KEY`
- `OLLAMA_MODEL=qwen3:8b`
- `OSS_ONLY=true`
- `OSS_SPECIALISTS_READY=true` only after every required specialist binding is verified.

Do not put secrets in Git. Do not set readiness flags just to bypass checks.

## Isolated Builder runner contract

The adapter in `functions/lib/builder-runner.js` requires:
- `BUILDER_RUNNER_URL` (HTTPS)
- `BUILDER_RUNNER_TOKEN` (strong token, at least 32 characters)

It sends project files to a separate runner with network access disabled and an untrusted-project execution profile. No runner is deployed yet. Do not execute generated project code inside a Pages request handler.

## Acceptance checklist before production

- [ ] Google sign-in tested in a real browser session.
- [ ] Browser-local Qwen model downloaded and tested on a real Android and desktop browser; memory, latency, and output quality recorded.
- [ ] Self-hosted Qwen 3 8B endpoint reachable over HTTPS; model tag verified.
- [ ] Specialist agent bindings tested end to end.
- [ ] Self-hosted Docling tested with representative documents.
- [ ] Durable document analysis tested from upload through completed synthesis, including pause/resume and user-scoped deletion.
- [ ] Isolated Builder runner deployed and tested with disposable untrusted projects.
- [ ] Website and app projects executed in the runner; tests and artifacts checked.
- [ ] Cross-user isolation, timeouts, rate limits, and failure paths tested.
- [ ] Production deployment reviewed and explicitly approved.

## Important limitations

Open-source software does not provide free unlimited compute. Browser-local inference uses the visitor's device and is limited by its memory, GPU/CPU, browser support, and battery. Server-side Qwen and Docling need an always-on host. No unlimited hosted service, production-ready Builder execution, live document extraction, or successful end-to-end acceptance test is claimed at this stage.
