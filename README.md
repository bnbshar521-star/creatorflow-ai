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
