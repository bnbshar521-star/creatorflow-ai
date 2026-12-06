# CreatorFlow Execution Bridge setup

## Current architecture

- `/api/build-task` authenticates Google users and starts a Durable Object Builder task.
- The Builder generates source files and reviews them.
- The browser saves accepted project files to the user's Supabase workspace.
- `/api/execution` is a separate authenticated GitHub commit bridge. It is deliberately not called automatically by the Builder: generated customer code must not be committed into the CreatorFlow application repository or production branch.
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
4. Sign in with Google before calling protected Builder and execution endpoints.
5. Use a disposable dedicated repository first. The bridge creates an isolated `generated/<project-uuid>` branch from that repository's `main` branch and stores each user's files under `projects/<user-id>/`. Verify the resulting commit independently.

## Important limits

- A successful Builder response means source files were generated and quality-reviewed; it does not mean the app was executed, tested in a runtime, or deployed.
- The GitHub bridge writes commits only when called with valid credentials. It is not yet wired to an automatic customer-project publish action.
- A real customer publishing workflow requires a dedicated repository per project (or a separate isolated Git provider integration), an explicit publish action, preview/test gates, and rollback support.
