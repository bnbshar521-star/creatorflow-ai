# CreatorFlow AI

A bilingual (Arabic/English) creator assistant with local conversation history, specialist modes, export, and theme settings.

## Run locally
Open `index.html` in a modern browser. The default public text endpoint is configured in the app. Browser storage is local to that device.

## Optional private AI provider
For a private server-side provider, deploy to Netlify and:
1. Import this repository into Netlify.
2. Add `OPENAI_API_KEY` as a Netlify secret.
3. Optionally set `OPENAI_BASE_URL` (defaults to `https://api.openai.com/v1`), `OPENAI_CHAT_MODEL` (defaults to `gpt-4o-mini`), and `CREATORFLOW_ALLOWED_ORIGIN` (your deployed origin).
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
