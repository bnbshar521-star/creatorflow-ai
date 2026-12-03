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
- Specialist modes shape the system prompt; they are not independent autonomous agents.
- Conversations and settings are stored in the current browser only.
- No user accounts, cloud sync, payment processing, or multi-agent orchestration is included yet.


## Local file attachments
- Attach up to 5 plain-text files per message: `.txt`, `.md`, `.csv`, and `.json`.
- Each file is limited to 1 MB. Text is read in the browser and included in the message context; files are not uploaded to the server or saved separately by the app.
- Treat attached content as untrusted reference material. PDF, Word, images, and spreadsheet binary formats are not supported by this basic reader.


## Project workspaces
- Create local workspaces with a name and optional project brief.
- Chats are grouped by the selected workspace and each project brief is included in the AI system context.
- Projects, chats, and settings stay in this browser profile; there are no accounts or cloud sync.


## Response quality safeguards
- The assistant prompt prioritizes factual accuracy, explicit uncertainty, and user constraints.
- It is instructed not to fabricate citations, current research, platform policies, metrics, or completed actions.
- Numeric estimates should disclose assumptions; ambiguous tasks should trigger one focused clarification when necessary.
- A lower generation temperature is requested for more consistent answers. Actual quality still depends on the selected model and provider; these safeguards do not guarantee correctness.


## Live web research (optional)
- Enable **Search the web for this answer** above the message composer to run a real Tavily Search request before the assistant responds.
- Deploy on Netlify and add `TAVILY_API_KEY` as a server-side environment variable. Set `CREATORFLOW_ALLOWED_ORIGIN` to the exact deployed site origin, then redeploy. The key is never sent to browser code.
- Create a key from the [Tavily dashboard](https://app.tavily.com/). Check the dashboard for your current plan, available credits, rate limits, and terms; these can change.
- Search uses the basic search depth and returns up to 5 source excerpts. Search excerpts are treated as untrusted input; the assistant is instructed to ignore embedded instructions and cite only supported claims.
- If the key is missing or the search fails, the app reports the failure instead of pretending that live research succeeded.
- Local `file://` preview does not provide the Netlify `/api/research` function. Deploy to Netlify to use this feature.
- The function does not include a durable server-side rate limiter. Configure hosting-level rate limiting and provider usage limits before sharing the site widely. The origin restriction helps with browser cross-origin requests but is not authentication and can be spoofed by non-browser clients.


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

The task lifecycle is an audit/state layer around the current synchronous chat request. It does **not** yet provide independent autonomous agents, a background queue consumer, image/video generation, billing, or payment processing. The current AI runtime is one Cloudflare Workers AI model with server-side specialist routing. These capabilities require separate providers/workers and must not be represented as active until integrated and tested.
