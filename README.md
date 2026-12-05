# CreatorFlow AI

## Live web research
- Enable **Search the web for this answer** above the message composer to search before the assistant responds.
- The Cloudflare Pages endpoint `/api/research` verifies the signed-in Google account on the server before searching.
- Preferred hosted provider: Tavily Search. Add `TAVILY_API_KEY` as an encrypted Cloudflare Pages environment variable (Production, and Preview only if needed), then redeploy. The key is used only server-side and is never sent to browser code.
- The endpoint requests basic search and up to 5 sources to keep usage predictable. Tavily's free allowance and rate limits can change; check the provider's current terms and usage dashboard. This is not unlimited service.
- Existing alternatives remain supported: Google Programmable Search using `GOOGLE_SEARCH_API_KEY` plus `GOOGLE_SEARCH_ENGINE_ID`, or a secured self-hosted SearXNG HTTPS endpoint using `SEARXNG_BASE_URL`.
- Do not expose an unauthenticated search service publicly. Add hosting-level rate limits and monitor provider quotas before opening the service to customers.
- Search returns up to 5 source excerpts. The assistant treats excerpts as untrusted evidence and should cite only claims supported by those sources.
- If no provider is configured, CreatorFlow reports that live search is not configured instead of pretending that research succeeded.
