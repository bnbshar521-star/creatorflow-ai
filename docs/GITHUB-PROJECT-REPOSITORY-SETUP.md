# GitHub project repository setup

This guide prepares the GitHub prerequisites for CreatorFlow's future project-save/publish integration. The current Builder generates code and runs background tasks, but `GITHUB_TOKEN` and `PROJECTS_GITHUB_REPOSITORY` are health checks only today: the current build-plan endpoint does not yet write files to GitHub or deploy projects. Do not describe project persistence or one-click publishing as enabled until the separate save/deploy implementation is merged and tested.

## 1. Create a dedicated private repository

In GitHub, create a new **Private** repository owned by the same account that owns CreatorFlow:
- Suggested name: `creatorflow-projects`
- Full repository name: `YOUR_GITHUB_USERNAME/creatorflow-projects`
- Do not reuse `bnbshar521-star/creatorflow-ai` for customer-generated projects.
- Do not add secrets, access tokens, or private customer files to the repository's source code.

A private repository is the safe default because generated projects may contain user data or business logic. Public visibility should be an explicit product decision, never the default.

## 2. Create a narrowly scoped GitHub token

Create a GitHub fine-grained personal access token:
- Resource owner: the account that owns `creatorflow-projects`.
- Repository access: **Only select repositories** → `creatorflow-projects`.
- Repository permissions: **Contents: Read and write**; **Metadata: Read-only**.
- No organization administration, account permissions, workflow permissions, or access to the CreatorFlow source repository is required for basic file commits.
- Set an expiry and rotate it periodically.

Do not paste the token into chat, source code, GitHub commits, or a public issue. Treat it like a password.

## 3. Add Cloudflare Pages environment settings

Cloudflare Dashboard → Workers & Pages → `creatorflow-ai` → Settings → Variables and Secrets → Production:

| Name | Type | Value |
|---|---|---|
| `GITHUB_TOKEN` | Secret / encrypted | The fine-grained token created above |
| `PROJECTS_GITHUB_REPOSITORY` | Text | `YOUR_GITHUB_USERNAME/creatorflow-projects` |

Add the same settings to Preview only if you intentionally want preview deployments to write to the project repository. Prefer leaving Preview unconfigured.

After saving, trigger a new Pages deployment so the production functions receive the new variables.

## 4. Verify configuration

Open `/api/health`. These checks should become true:
- `github_token_secret`
- `dedicated_projects_repository`

The overall health status may still report `needs_configuration` if another required setting is missing.

## 5. What is still required in code

These environment values alone do not activate project persistence. The next code phase must implement and test:
1. Authenticated project-save endpoint that accepts only validated project files.
2. Safe per-user project paths and repository commits using the server-side token.
3. Project listing/readback with ownership checks.
4. Conflict handling, size limits, secret-file rejection, and audit metadata.
5. A separate, explicitly authorized deployment integration. Saving source code to GitHub is not the same as deploying a live website.

Never expose the token to the browser. Never accept arbitrary repository names, branches, or GitHub API URLs from a client request.
