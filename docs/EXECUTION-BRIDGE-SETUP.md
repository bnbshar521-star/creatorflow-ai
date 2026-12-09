# CreatorFlow Execution Bridge setup

## Current architecture

- `/api/build-task` authenticates Google users and starts a Durable Object Builder task.
- The Builder generates source files and reviews them.
- `/api/build-plan` now calls `/api/execution` automatically only when the generated files pass the Builder quality gate and all encrypted execution settings are present.
- The execution bridge writes customer files only to the dedicated projects repository, on an isolated `generated/<project-uuid>` branch, under that user's folder. It never writes to the CreatorFlow application repository.
- If the secrets are not configured yet, code generation still returns its reviewed files and reports `execution.status: "awaiting_secrets"`; it does not claim the files were saved.
- `/api/health` reports only whether required bindings/secrets are configured. It never returns secret values.

## Required Cloudflare Pages production secrets

Open Cloudflare Dashboard → Workers & Pages → creatorflow-ai → Settings → Variables and Secrets → Production.

Add these as **encrypted secrets**, not plain text variables:

1. `SUPABASE_SERVICE_ROLE_KEY`: the service-role secret from the CreatorFlow Supabase project.
2. `GITHUB_TOKEN`: a GitHub fine-grained personal access token scoped only to a dedicated repository used for generated projects, with Contents read/write permission.
3. `PROJECTS_GITHUB_REPOSITORY`: the dedicated repository name in `owner/repository` format. It must not be `bnbshar521-star/creatorflow-ai`.

Do not paste either value into GitHub, source files, browser JavaScript, chat messages, or screenshots. Never use the CreatorFlow app repository as the destination for untrusted generated customer code.

Repeat configuration for Preview only if preview deployments need the bridge. Save changes and trigger a fresh Pages deployment.

## Verify

1. Open `https://creatorflow-ai-at6.pages.dev/api/health`.
2. Confirm `ai`, `search_database`, `builder_tasks`, `website_builder`, and `app_builder` are true.
3. Confirm both secret checks are true before testing `/api/execution`.
4. Ensure the dedicated projects repository has a `main` branch (an initial README is sufficient).
5. Sign in with Google and generate a small test project. When the quality gate passes, confirm the Builder response reports `execution.status: "saved"` and verify the commit on its isolated `generated/<project-uuid>` branch under `projects/<user-id>/`.

## Important limits

- A successful Builder response means source files were generated and quality-reviewed; it does not mean the app was executed, tested in a runtime, or deployed.
- Automatic persistence is implemented, but it remains inactive until the owner configures the three encrypted settings above and creates the dedicated repository.
- Saving source code is not the same as running or publishing a customer project. Dedicated Cloudflare Pages deployment is now implemented for validated static websites after the owner configures CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID. Runtime execution and publishing of projects that require server-side APIs or databases remain future work.


## Independent static website hosting

The explicit Publish action creates a dedicated Cloudflare Pages project for a validated static website. Each project receives its own `https://<project-name>.pages.dev` address. Deployment uses Cloudflare Pages Direct Upload and stores the Pages project/deployment identifiers in `project_publications`.

Add these production settings to the CreatorFlow Pages project:

1. `CLOUDFLARE_API_TOKEN` as an encrypted secret. Create a token with Cloudflare Pages Write permission for the account.
2. `CLOUDFLARE_ACCOUNT_ID` as a plain-text variable containing the 32-character account ID.

Unpublish deletes the Pages project created by CreatorFlow and then removes its publication record. Never reuse this token in browser code or customer project files.

Dedicated Pages deployment currently supports validated static websites only. Projects requiring server-side APIs, databases, package builds, or long-running processes are not published by this path. A separate Pages URL is not proof that application workflows work. Cloudflare usage is finite and may incur costs; do not promise unlimited capacity or zero-cost hosting.
