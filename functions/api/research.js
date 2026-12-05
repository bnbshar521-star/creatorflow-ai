const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";

function headers(origin = "") {
  const allowed = origin === ALLOWED_ORIGIN || /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGIN,
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  };
}
function reply(data, status = 200, origin = "") {
  return new Response(JSON.stringify(data), { status, headers: headers(origin) });
}
function allowedOrigin(origin) {
  return !origin || origin === ALLOWED_ORIGIN || /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
}
export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: headers(request.headers.get("Origin") || "") });
}
async function googleUser(request) {
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token || token.length > 8192) return { error: "Sign in with Google to search the web.", status: 401 };
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000)
    });
  } catch {
    return { error: "Could not verify your sign-in.", status: 503 };
  }
  if (!response.ok) return { error: "Your session is invalid or expired. Please sign in again.", status: 401 };
  const user = await response.json().catch(() => null);
  const isGoogle = user?.app_metadata?.provider === "google" ||
    (Array.isArray(user?.identities) && user.identities.some((identity) => identity.provider === "google"));
  if (!user?.id || !isGoogle) return { error: "CreatorFlow accepts Google accounts only.", status: 403 };
  return { user };
}
function normalizeGoogleResults(items) {
  return (Array.isArray(items) ? items : []).slice(0, 5).map((item) => ({
    title: String(item.title || "Untitled source").slice(0, 240),
    url: String(item.link || ""),
    content: String(item.snippet || "").slice(0, 1400),
    publishedDate: String(item.pagemap?.metatags?.[0]?.["article:published_time"] ||
      item.pagemap?.metatags?.[0]?.["date"] || "").slice(0, 80)
  })).filter((item) => /^https?:\/\//i.test(item.url));
}
function normalizeSearxResults(items) {
  return (Array.isArray(items) ? items : []).slice(0, 5).map((item) => ({
    title: String(item.title || "Untitled source").slice(0, 240),
    url: String(item.url || ""),
    content: String(item.content || item.snippet || "").slice(0, 1400),
    publishedDate: String(item.publishedDate || item.published_date || "").slice(0, 80)
  })).filter((item) => /^https?:\/\//i.test(item.url));
}
function normalizeTavilyResults(items) {
  return (Array.isArray(items) ? items : []).slice(0, 5).map((item) => ({
    title: String(item.title || "Untitled source").slice(0, 240),
    url: String(item.url || ""),
    content: String(item.content || item.snippet || "").slice(0, 1400),
    publishedDate: String(item.published_date || item.publishedDate || "").slice(0, 80)
  })).filter((item) => /^https?:\/\//i.test(item.url));
}
export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  if (!allowedOrigin(origin)) return reply({ error: "Origin not allowed." }, 403, origin);
  const auth = await googleUser(request);
  if (auth.error) return reply({ error: auth.error }, auth.status, origin);
  let body;
  try { body = await request.json(); } catch { return reply({ error: "Invalid JSON request." }, 400, origin); }
  const query = typeof body?.query === "string" ? body.query.trim() : "";
  if (query.length < 3 || query.length > 400) return reply({ error: "Search query must contain 3 to 400 characters." }, 400, origin);

  // Tavily is the preferred hosted provider. Keep its key in Cloudflare secrets only.
  if (env.TAVILY_API_KEY) {
    try {
      const response = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.TAVILY_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ query, search_depth: "basic", max_results: 5, include_answer: false }),
        signal: AbortSignal.timeout(12000)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return reply({
        error: response.status === 429
          ? "The live search provider has reached its current usage limit. Please try again later."
          : "Tavily Search returned an error. Check the server-side API secret and provider status.",
        code: response.status === 429 ? "SEARCH_RATE_LIMITED" : "TAVILY_SEARCH_FAILED"
      }, response.status === 429 ? 429 : 502, origin);
      return reply({ provider: "Tavily", results: normalizeTavilyResults(data.results) }, 200, origin);
    } catch {
      return reply({ error: "Tavily Search could not be reached. Please try again.", code: "TAVILY_SEARCH_UNAVAILABLE" }, 502, origin);
    }
  }

  const googleKey = env.GOOGLE_SEARCH_API_KEY || env.GOOGLE_CSE_API_KEY;
  const googleEngine = env.GOOGLE_SEARCH_ENGINE_ID || env.GOOGLE_CSE_ID;
  if (googleKey && googleEngine) {
    try {
      const url = new URL("https://www.googleapis.com/customsearch/v1");
      url.searchParams.set("key", googleKey);
      url.searchParams.set("cx", googleEngine);
      url.searchParams.set("q", query);
      url.searchParams.set("num", "5");
      const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return reply({ error: "Google Search returned an error. Check the Google API key, search engine ID, and quota.", code: "GOOGLE_SEARCH_FAILED" }, 502, origin);
      const results = normalizeGoogleResults(data.items);
      return reply({ provider: "Google Programmable Search", results }, 200, origin);
    } catch {
      return reply({ error: "Google Search could not be reached. Please try again.", code: "GOOGLE_SEARCH_UNAVAILABLE" }, 502, origin);
    }
  }

  if (env.SEARXNG_BASE_URL) {
    try {
      const base = String(env.SEARXNG_BASE_URL).replace(/\/+$/, "");
      const url = new URL(base + "/search");
      url.searchParams.set("format", "json");
      url.searchParams.set("q", query);
      const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return reply({ error: "The configured search service returned an error.", code: "SEARCH_PROVIDER_FAILED" }, 502, origin);
      return reply({ provider: "Self-hosted SearXNG", results: normalizeSearxResults(data.results) }, 200, origin);
    } catch {
      return reply({ error: "The configured search service could not be reached.", code: "SEARCH_PROVIDER_UNAVAILABLE" }, 502, origin);
    }
  }

  return reply({
    error: "Live search is not configured yet. Add TAVILY_API_KEY as a Cloudflare Pages secret, or configure an existing supported search provider.",
    code: "SEARCH_NOT_CONFIGURED"
  }, 503, origin);
}
