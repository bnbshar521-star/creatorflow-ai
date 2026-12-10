# CreatorFlow AI — platform expansion and buyer-readiness plan

## Product goal

Turn CreatorFlow into a user-directed AI work platform: one conversation interface, a central orchestrator, specialist agents, real project artifacts, verifiable quality checks, and a clean buyer-operated deployment path.

A feature is not considered complete because an agent class or button exists. It is complete only when its end-to-end workflow, permissions, failure states, tests, and documentation are verified.

## Capability map

| Area | Existing foundation | Completion requirement |
|---|---|---|
| Website and app builder | Builder task Durable Object, architect, website/app agents, design constraints, project workspace, static publishing | End-to-end browser test from prompt to saved files, preview, validation, ZIP/export, and successful live deployment |
| Specialist agents | Analysis, intent, research, fact-check, quality, developer, design, file, audio, video, marketing, task planner/executor classes | Verify each agent's real task contract, routing, error handling, model usage, and integration; remove or label inactive capabilities |
| Research | Owned D1 search index, source ingestion, research and verification routes | Source freshness, provenance, crawler governance, ranking quality, abuse limits, and search evaluation suite |
| Files | Workspace storage and file analysis agent | Safe PDF/DOCX/XLSX extraction, size limits, multi-step jobs, downloadable outputs, and per-user isolation tests |
| Images | Image generation endpoint and ComfyUI runtime adapter | Provider-independent job contract, output storage, preview, download, licensing checks, and resource-aware queueing |
| Audio | Speech endpoint and audio agent | Self-hosted speech-to-text/text-to-speech adapters, supported-language matrix, audio storage, and browser playback tests |
| Video | Video agent and renderer test foundation | Real rendering worker, job queue, progress, cancellation, output storage, and hardware/resource requirements |
| Owner console | Health endpoint and operational metadata | Authenticated owner role, users/projects/jobs overview, failure logs, usage and capacity metrics, safe controls, and audit trail |
| Commercial operations | Supabase auth and project ownership | Subscription integration chosen by buyer, entitlements, quotas/cost controls, invoices/webhooks, and tenant isolation |
| Buyer handoff | Ollama adapter, Docker Compose starter, buyer guide | Reproducible install, environment validation, migrations, backup/restore, secret rotation, smoke tests, and ownership-transfer checklist |

## Delivery order

### Gate 0 — correctness and reliability
- Strict OSS health checks must reject managed inference as a fallback.
- A deployment is only called published after Cloudflare reports a completed successful stage.
- Failed, queued, and deploying states remain explicit in API responses and UI.
- Run all CI tests and a real authenticated smoke test where credentials and a buyer-owned model endpoint are available.

### Gate 1 — builder product quality
- Preserve the user's exact brief and design constraints.
- Generate and save complete project file trees.
- Validate every HTML, CSS, JS, and local asset reference.
- Provide working preview, version history, export/download, and publish lifecycle.
- Add browser-based acceptance tests for Arabic RTL and English LTR projects, responsive layouts, forms, navigation, and missing assets.

### Gate 2 — agent orchestration
- Define a versioned JSON contract for each specialist.
- Route by task type and complexity; use only agents required for the request.
- Add bounded retries, timeout/cancellation, durable progress, idempotency, and recovery.
- Record agent name, model/provider, duration, status, and redacted error metadata.
- Require quality review and explicit user-constraint checks before delivery.

### Gate 3 — files and media
- Add queued, resumable jobs for document, image, audio, and video work.
- Store outputs in buyer-configured object storage (for example R2 or compatible S3 storage).
- Keep model inference and media rendering on buyer-controlled/self-hosted compute where practical.
- Publish exact hardware, model-license, and storage requirements; never promise infinite or zero-cost compute.

### Gate 4 — owner console and commercial readiness
- Enforce owner/admin roles server-side; never trust a hidden UI control as authorization.
- Add tenant-scoped user/project/job views, audit events, system health, and cost/capacity reporting.
- Keep billing provider integration modular so the buyer can select a legally and commercially suitable provider.
- Add usage limits, abuse prevention, and customer data export/deletion workflows.

### Gate 5 — buyer handoff
- Document every required Cloudflare, Supabase, GitHub, storage, and model setting.
- Provide a clean environment template with placeholders only.
- Provide migration, backup, restore, rollback, and secret-rotation instructions.
- Include a capability matrix distinguishing implemented, configured, and not-yet-verified features.
- Deliver reproducible CI and smoke-test evidence.

## Non-negotiable acceptance rules

1. No feature may be advertised as unlimited, free to operate, production-ready, or self-hosted until the relevant runtime and resource requirements are tested.
2. Never execute untrusted generated application code inside the main Pages/Worker runtime. Use an isolated buyer-provided runner or an appropriate sandbox.
3. Never expose service-role keys, GitHub tokens, Cloudflare tokens, model credentials, or private environment values to browser code or logs.
4. All project reads/writes and job status checks must enforce authenticated ownership on the server.
5. A publish success message requires a confirmed successful deployment stage and a reachable public URL.
6. Every major workflow needs tests for success, invalid input, missing configuration, provider failure, authorization failure, and retry behavior.

## Current status

This plan is an implementation and acceptance specification, not a claim that every listed capability is already complete. Existing agent classes, adapters, and endpoints are foundations; each still needs the integration and acceptance evidence listed above.
