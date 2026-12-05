# CreatorFlow AI

A bilingual (Arabic/English) creator assistant with local conversation history, specialist modes, export, and theme settings.

## Run locally
Open `index.html` in a modern browser. The default public text endpoint is configured in the app. Browser storage is local to that device.

## Optional private AI provider
For a private server-side provider, deploy to Netlify and:
1. Import this repository into Netlify.
2. Add `OPENAI_API_KEY` as a Netlify secret.
3. Set `CREATORFLOW_ALLOWED_ORIGIN` to your exact deployed site origin (for example, `https://your-site.netlify.app`). This restricts browser cross-origin requests. Optionally set `OPENAI_BASE_URL` (defaults to `https://api.openai.com/v1`) and `OPENAI_CHAT_MODEL` (defaults to `gpt-4o-mini`).
4. Redeploy.
5. In CreatorFlow Settings, set the API endpoint to `/api/chat` and leave the API key field blank.

The function keeps the provider key on the server. The browser endpoint is public, so add hosting-level rate limiting/abuse protection and provider usage limits before offering it publicly. API usage may incur charges.

## Current scope
- Google-only Supabase sign-in and cloud project/conversation sync are implemented; browser storage remains an offline cache. Google OAuth must be configured in Supabase.
- The central response uses self-hosted Ollama when OLLAMA_BASE_URL is configured. Cloudflare Workers AI remains the default fallback unless OSS_ONLY=true.
- The first independent agent layer is now deployed as a separate Cloudflare Worker with two SQLite-backed Durable Object agents: message analysis and intent understanding.
- Payment processing, subscriptions/credits, video generation, and autonomous code execution are not implemented yet. Image generation has configured-provider support; the self-hosted ComfyUI adapter is included in the repository.


## CreatorFlow Studio tools

Open **Explore tools** from the signed-in workspace to access CreatorFlow Studio.

- **Image Lab:** preview a local image, resize it, convert it to WebP/JPEG/PNG, and download the result. If only width or height is entered, the other dimension is calculated to preserve aspect ratio. Canvas output is capped at 40 million pixels.
- **Video Lab:** inspect local video metadata, preview a selected time range, and export that range as WebM when the browser supports MediaRecorder and canvas capture. MP4 export is not provided.
- **Prompt Studio:** assemble reusable prompt templates for images, videos, consistent characters, and product ads. It does not call an AI model.
- **Brand Kit:** save brand name, tagline, voice/audience notes, and colors in the current browser's local storage; export CSS color tokens.

Studio image/video processing happens in the browser. Selected files are not uploaded by these tools. Brand Kit data is local to the browser profile and is not cloud-synced. Browser support varies, especially for WebM export on mobile devices.

## Local file attachments
- Attach up to 5 plain-text files per message: `.txt`, `.md`, `.csv`, and `.json`.
- Each file is limited to 1 MB. Text is read in the browser and included in the message context; files are not uploaded to the server or saved separately by the app.
- Treat attached content as untrusted reference material. PDF, Word, images, and spreadsheet binary formats are not supported by this basic reader.


## Project workspaces and website/app builder
- Ask for a website or application directly in the main chat; explicit build requests are routed to the dedicated Builder, and generated files are saved to your private workspace.
- Open `/workspace.html` from the signed-in CreatorFlow site to manage, edit, preview, and export website or application projects.
- The Builder uses the dedicated architecture, quality-review, and website/app generation agents, then saves generated source files to the signed-in user's private Supabase workspace.
- Edit individual source files, preview HTML projects in an isolated browser frame, and download either one file or the complete project as a ZIP archive.
- Project files are protected by Supabase Row Level Security. The workspace currently allows up to 20 files per project, 30,000 characters per file, and 120,000 characters total.
- The preview is a front-end sandbox: it does not run backend services, allow external network requests, or deploy the generated project.


## Response quality safeguards
- The assistant prompt prioritizes factual accuracy, explicit uncertainty, and user constraints.
- It is instructed not to fabricate citations, current research, platform policies, metrics, or completed actions.
- Numeric estimates should disclose assumptions; ambiguous tasks should trigger one focused clarification when necessary.
- A lower generation temperature is requested for more consistent answers. Actual quality still depends on the selected model and provider; these safeguards do not guarantee correctness.


## Live web research (Google Programmable Search)
- Enable **Search the web for this answer** above the message composer to search before the assistant responds.
- The Cloudflare Pages endpoint `/api/research` verifies the signed-in Google account on the server and supports Google Programmable Search JSON API.
- Add `GOOGLE_SEARCH_API_KEY` and `GOOGLE_SEARCH_ENGINE_ID` as encrypted Cloudflare Pages environment variables for Production (and Preview if needed), then redeploy. These values are never sent to browser code.
- Create a Programmable Search Engine in Google Programmable Search and enable the Custom Search JSON API in Google Cloud. Google API quotas and terms apply; check the current Google dashboard before launch.
- Optional self-hosted fallback: set `SEARXNG_BASE_URL` to a secured SearXNG HTTPS endpoint. Do not expose an unauthenticated search service publicly.
- Search returns up to 5 source excerpts. The assistant treats excerpts as untrusted evidence and should cite only claims supported by those sources.
- If Google credentials or the fallback are missing, CreatorFlow reports that live search is not configured instead of pretending that research succeeded. Add hosting-level rate limits and monitor provider quotas before opening the service to customers.


## Image attachments
- The composer accepts up to 3 PNG, JPG, or WEBP images per message, up to 1 MB each.
- Images are previewed in the chat and sent as OpenAI-compatible vision message parts.
- Image understanding requires a vision-capable model/provider. For the private Netlify route, configure `OPENAI_API_KEY`, `OPENAI_BASE_URL` if using a compatible provider, and `OPENAI_CHAT_MODEL` to a vision-capable model, then set the app API endpoint to `/api/chat`.
- Image bytes are held in memory for the active session and are not written into browser conversation history. The server proxy validates image MIME types and caps the request size.
- Do not use a public shared deployment with a paid provider key until authentication and reliable server-side rate limiting are configured.


## Phase 1 — Accounts and cloud persistence (Supabase)

The database schema is in `supabase/schema.sql`. It creates:
- User profiles linked to Supabase Auth.
- User-owned projects.
- User-owned conversations with JSON message history.
- Row Level Security (RLS) policies so an authenticated user can only access their own rows.
- Indexes and updated-at triggers.

### Activate the database
1. Create a Supabase project at https://supabase.com/dashboard.
2. Open **SQL Editor** in that project.
3. Open `supabase/schema.sql` from this repository, copy its full contents, paste into SQL Editor, and run it.
4. In **Project Settings → API**, copy the Project URL and the **anon / publishable** key.
5. Keep the **service_role / secret** key private. Never paste it into the browser, GitHub, or chat.
6. Configure Auth → URL Configuration with the deployed CreatorFlow site URL as the Site URL and add the exact deployed URL to Redirect URLs.

**Database status (2026-12-03):** The schema has been applied to the connected `CreatorFlow AI` Supabase project and verified. The `profiles`, `projects`, and `conversations` tables exist with RLS enabled. The frontend sign-in and cloud-sync integration is a separate remaining implementation step; until that is completed, the website continues using browser-local storage. Do not assume existing browser data is backed up to the cloud.

## Google-only sign-in and cloud sync

The frontend now uses the pinned Supabase JavaScript SDK and Google OAuth only. Signed-in users have per-account cloud projects and conversation history; local browser storage is namespaced by Supabase user ID as an offline cache. Existing local conversations are imported into the first Google account used on that browser.

### One-time Google provider setup (required before sign-in can succeed)

1. In Supabase, open **Authentication → Sign In / Providers → Google** and enable Google.
2. Create a Google OAuth client of type **Web application** in Google Cloud Console.
3. In the Google OAuth client, add this authorized redirect URI:
   `https://rkapweycieakywvnhwsw.supabase.co/auth/v1/callback`
4. Copy the Google Client ID and Client Secret into the Supabase Google provider fields and save. Do not put the Client Secret in GitHub or frontend code.
5. In Supabase **Authentication → URL Configuration**, set the Site URL to the deployed CreatorFlow Pages URL and add that exact URL (including `/creatorflow-ai/` if it is the project Pages path) to the Redirect URLs allow list.
6. Keep Google as the only sign-in option exposed by the app. The frontend rejects sessions without a Google identity.

The browser uses only the Supabase project URL and publishable key. Never expose a service-role or secret key. Google OAuth cannot be completed until the owner supplies and configures their own Google OAuth Client ID and Client Secret in Supabase.

### Cloud data behavior
- RLS restricts projects and conversations to the signed-in user.
- Local projects and conversations are uploaded on first sign-in, then read from Supabase.
- Subsequent project/conversation changes are synchronized to the signed-in user's rows.
- Image binary attachments are not stored in the cloud conversation history; text and other supported message metadata are saved.
- If cloud access is temporarily unavailable, the browser cache remains available and a status notice is shown.

## Task lifecycle tracking

The connected Supabase project now includes `public.agent_tasks`, with idempotent task creation and guarded status transitions. The Cloudflare Pages chat handler records a task lifecycle only when the server-side `SUPABASE_SERVICE_ROLE_KEY` secret is configured. Add that secret in Cloudflare Pages → Settings → Variables and Secrets (production and preview as needed), then redeploy. Never add it to GitHub or browser code.

The task lifecycle is an audit/state layer around the current synchronous chat request; it is not a background queue consumer.

### Independent analysis and intent agents (first stage)
- A separate Worker, `creatorflow-agent-orchestrator`, hosts two independent SQLite-backed Durable Object agents: `MessageAnalysisAgent` and `IntentUnderstandingAgent`.
- The Pages chat function invokes both agents in parallel for non-trivial messages, then passes their structured findings to the central response model.
- Each agent stores only minimal run metadata (agent name, status, timestamp, and input character count); it does not persist the submitted message or conversation text.
- Both agents currently use the existing Cloudflare Workers AI model binding. They are separate agent runtimes, not separate third-party model vendors.
- Simple acknowledgements skip the extra agent calls. Other messages can use two additional inference calls before the central response, so model quota is consumed faster.
- Planner, tool-selection, execution, and quality-review agents are future stages and are not active yet.

Workers AI includes 10,000 Neurons per day on the Free plan. Free-plan requests fail after that daily allowance is reached; usage above the allowance on the Paid plan is billed. Do not upgrade or enable paid billing without the owner's explicit approval.


## AI Image and Motion Video Studio

- **AI Image:** signed-in Google users can generate a JPEG image from a text prompt using Cloudflare Workers AI `@cf/black-forest-labs/flux-1-schnell`. The request is authenticated server-side through `/api/generate-image`; the browser receives the generated image and downloads it locally.
- **Motion Video:** create a short WebM clip from a still image with a smooth pan/zoom camera effect, optional title overlay, and 16:9, 9:16, or 1:1 framing. This is a local canvas animation, not AI-generated character motion.
- **Video trim:** export a selected segment of an uploaded video as WebM when the browser supports MediaRecorder and canvas capture. MP4 export and text/image-to-video AI generation are not included.
- Generation requires the Cloudflare Pages Workers AI binding already declared in `wrangler.toml`, a valid Google sign-in, and available Workers AI quota. Usage limits and pricing can change; check the Cloudflare dashboard before public/commercial use.
- Image prompts are limited to 1,800 characters. Uploaded still images and video files used by the local tools stay in the browser; generated images are returned from the authenticated server endpoint and are not automatically stored in cloud projects.


## Website & App Builder — architecture and code-generation stages

Website and application requests are routed through a dedicated Builder pipeline:

- `BuilderArchitectAgent` creates a structured blueprint covering routes, components, design system, data model, API contracts, workflows, security, accessibility, responsive behavior, and acceptance tests.
- `BuilderQualityAgent` independently checks the blueprint for missing requirements, contradictions, security gaps, and test coverage.
- The dedicated `WebsiteBuilderAgent` or `AppBuilderAgent` generates the implementation for the matching project type; the Developer Agent remains available for general coding and debugging tasks.
- The authenticated chat route sends website/app requests through these agents and gives the central assistant the generated files to present with their paths.
- The authenticated `POST /api/build-plan` endpoint returns the blueprint, quality review, and generated source files as JSON.

### Current boundaries

The Builder selects a dedicated website or application specialist after the architecture and quality-review stages. It validates generated relative file paths, rejects unsafe paths/secrets files, and applies per-file and total-output limits. It does not yet write those files into a persistent per-user project, execute arbitrary project builds, provide a live preview/sandbox, run browser-based end-to-end tests, or publish a generated app. The API explicitly reports that files are not saved, tests are not executed, and deployment has not occurred. These require separate workspace, sandbox, and deployment stages with authorization and resource limits.

### Deployment and maintenance

- The orchestrator Worker is on Durable Object migration `v6`, including `BuilderArchitectAgent` and `BuilderQualityAgent`.
- Pages binds the architecture, quality, and Developer agents from `creatorflow-agent-orchestrator`.
- CI checks JavaScript syntax, required agent bindings, Studio structure, and authenticated API/CORS regression tests.
- The agents use the existing Cloudflare Workers AI binding. Availability, daily quotas, and applicable charges still apply; never promise unlimited usage.



## Open-source self-hosted runtime

See [open-source/README.md](open-source/README.md) for the Ollama, ComfyUI, Qdrant, and SearXNG integration plan and local Docker Compose stack. Set OLLAMA_BASE_URL to use a self-hosted Ollama model for chat. Set COMFYUI_BASE_URL and COMFYUI_WORKFLOW_JSON to use a self-hosted ComfyUI workflow for images. Set OSS_ONLY=true to prevent chat and image endpoints from falling back to managed providers. Self-hosted services must be secured and reachable from the Cloudflare Pages runtime; local Docker ports are bound to loopback and are for development only.


## Project Workspace and isolated preview

- **Project Workspace:** authenticated Google users can create a project, save up to 20 source files (120,000 characters total), reopen them across sessions, edit a file, and download the selected file.
- Source files are stored in the `public.project_files` table. Row Level Security ties every file to its owner and parent project; the API independently verifies the Google session and enforces path and size limits.
- **Live Preview:** static HTML/CSS/JavaScript is rendered in a sandboxed iframe with a restrictive Content Security Policy. The preview cannot access the parent app, call APIs, submit forms, or load remote scripts/styles.
- The preview is a front-end preview only. It does not execute backend services, install packages, run a build tool, or publish a production deployment. Generated backend-dependent app features remain unconnected until a separate isolated runtime is implemented.
- Open **My projects** in the main app to enter the workspace. The same Google session is used.
