# CreatorFlow AI — pre-release and buyer acceptance test plan

Use this checklist before calling a build, deployment, or handoff production-ready. Record the date, commit SHA, environment, tester, and evidence for every run. Do not put credentials, private customer content, or secret values in screenshots or logs.

## A. Deployment and basic availability

- [ ] Open the production site: https://creatorflow-ai-at6.pages.dev
- [ ] Confirm the page loads without a browser console error that blocks the chat.
- [ ] Open https://creatorflow-ai-at6.pages.dev/api/health and save the JSON response with secrets removed.
- [ ] Confirm the response identifies CreatorFlow AI and includes the checks object.
- [ ] Treat `ready`, `degraded`, and `needs_configuration` as distinct states; do not hide missing configuration.
- [ ] Confirm the exact deployed commit in Cloudflare Pages matches the intended GitHub commit.
- [ ] Confirm the GitHub Actions validation workflow for that commit completed successfully.

A successful homepage response is not proof that authentication, inference, project generation, storage, or publishing works.

## B. Authentication and tenant isolation

Run with two separate test accounts and non-sensitive test data.

- [ ] Sign in with Google using account A.
- [ ] Refresh the page and confirm the expected session behavior.
- [ ] Sign out and confirm protected actions require sign-in.
- [ ] Sign in with account B.
- [ ] Confirm account B cannot read, modify, export, or publish account A's projects by changing an ID or request payload.
- [ ] Confirm server-side authorization rejects missing and invalid sessions.
- [ ] Confirm no Supabase service-role key or provider token appears in browser source, network responses, or logs.

Do not use real customer data for these tests.

## C. Website and app Builder — core acceptance

Use a clean test account and run each prompt separately.

### C1. Arabic RTL website
Prompt: "أنشئ موقعاً عربياً لمقهى باسم ركن القهوة. اجعل التصميم باتجاه RTL، والألوان كحلي وذهبي، مع أقسام الرئيسية والمنيو ومن نحن والتواصل، وتصميم متجاوب."

- [ ] Task is created and progress reaches a terminal state.
- [ ] Generated file tree contains the expected entry HTML, styles, scripts, and referenced local assets.
- [ ] Preview opens and has no missing local assets.
- [ ] Text direction is RTL and the requested colors/sections are present.
- [ ] Mobile layout is usable without horizontal overflow.
- [ ] Project audit has no errors or security findings.
- [ ] Quality review is passed before the build is marked ready for review.

### C2. English LTR website
Prompt: "Create a responsive English portfolio website with a white and forest-green palette, Home, Work, About, and Contact sections, and working navigation."

- [ ] Layout is LTR and content is English.
- [ ] Requested colors and sections are present.
- [ ] Navigation and responsive behavior work.
- [ ] Project audit and quality review pass.

### C3. App project
Prompt: "Create a small task tracker app with add, complete, filter, and delete task interactions. Use a clean responsive layout."

- [ ] Generated app files are complete.
- [ ] Preview loads without runtime errors.
- [ ] Add, complete, filter, and delete interactions work.
- [ ] Audit and quality review pass.

If any prompt is not fully satisfied, record the task ID, expected behavior, actual behavior, and relevant redacted logs. Do not mark the feature as accepted just because files were generated.

## D. Negative and security tests

- [ ] Submit an empty prompt and confirm a clear validation message.
- [ ] Submit an excessively long prompt and confirm safe rejection or bounded handling.
- [ ] Verify malformed project files are rejected by the deterministic audit.
- [ ] Verify missing local HTML/CSS assets are reported.
- [ ] Verify unsafe URL protocols and duplicate IDs are reported.
- [ ] Verify a project with a failed audit is not marked `ready_for_review`.
- [ ] Verify queued/deploying publish states are never shown as published.
- [ ] Verify a failed provider request produces a clear error and does not claim success.
- [ ] Verify retrying a task does not create duplicate side effects where idempotency is required.

## E. Open-source inference handoff

This section requires the buyer's own Ollama host and a model whose license has been checked for the intended commercial use.

- [ ] Configure `OSS_ONLY=true`, `OLLAMA_BASE_URL`, and `OLLAMA_MODEL` on the Agent Orchestrator Worker.
- [ ] Configure the Pages runtime separately if the chat API uses it.
- [ ] Confirm the selected model is installed on the buyer's host.
- [ ] Run a website-generation task and verify the specified design constraints.
- [ ] Stop Ollama and submit another task.
- [ ] Confirm the request fails clearly and does not silently use a managed inference provider.
- [ ] Restart Ollama and confirm the workflow recovers.
- [ ] Confirm the endpoint is HTTPS and authenticated; never expose Ollama directly to the public internet.

A code-level test of strict mode is not a substitute for this live buyer-runtime test.

## F. Files, media, and other specialist agents

Only mark a capability accepted after its complete workflow is tested.

- [ ] PDF: upload a small permitted PDF, extract expected text, handle a corrupt file, and confirm size/type limits.
- [ ] DOCX: extract headings and paragraphs from a test document and handle malformed input.
- [ ] XLSX: read a test workbook with multiple sheets and verify values are preserved.
- [ ] Image: generate using the configured self-hosted ComfyUI workflow, store the output, preview it, and verify download.
- [ ] Audio: test transcription and speech output separately, including unsupported-language and provider-failure cases.
- [ ] Video: verify a real render job, progress, timeout/cancellation, stored output, and playback. A renderer unit test alone does not establish an operational video service.
- [ ] Long tasks: verify durable progress, refresh recovery, cancellation, timeout, and no duplicate completion.
- [ ] Research: verify every material factual answer is supported by source URLs and dated evidence where freshness matters.

If the relevant runtime, storage, or hardware is not configured, mark the capability "not configured / not live-tested", not "passed".

## G. Project storage and publishing

The dedicated GitHub project repository settings are prerequisites, not proof of working persistence.

- [ ] Save a generated project using an authenticated server-side flow.
- [ ] Read it back using the same owner account.
- [ ] Confirm another account cannot access it.
- [ ] Confirm secrets and environment files are rejected from commits/exports.
- [ ] Confirm size limits, conflict handling, and audit metadata.
- [ ] Publish only after an actual deployment reports a successful terminal stage.
- [ ] Open the returned public URL and verify the deployed project is reachable.
- [ ] Confirm queued/deploying/failed states are accurately represented.

If the save/read/deploy endpoints are not implemented in the tested commit, mark this section blocked. Do not treat GitHub token health checks as proof of persistence.

## H. Buyer transfer and operational handoff

- [ ] Buyer has their own GitHub, Cloudflare, Supabase, storage, and model-host accounts.
- [ ] Buyer rotates all tokens and secrets; seller credentials are not transferred.
- [ ] Buyer applies database migrations and verifies backups.
- [ ] Buyer configures domain, OAuth redirect URLs, environment variables, and access roles.
- [ ] Buyer selects models and confirms model/dependency licenses.
- [ ] Buyer runs sections A–G in their own environment.
- [ ] Buyer receives a capability matrix with implemented, configured, passed, blocked, and not-yet-tested statuses.

## Test result record

For each test run, record:

| Field | Value |
|---|---|
| Date and time (UTC) | |
| Git commit SHA | |
| Cloudflare deployment ID | |
| Environment (preview/production/buyer) | |
| Tester | |
| Sections completed | |
| Passed / failed / blocked | |
| Issue IDs and evidence locations | |

## Release decision

A release is accepted only when the core Builder workflows pass, security and tenant-isolation checks pass, the deployed commit is identified, and all unconfigured capabilities are disclosed. A green CI run validates the checks in that workflow; it does not prove live third-party integrations or buyer-owned infrastructure.
