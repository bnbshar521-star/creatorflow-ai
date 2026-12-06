import { normalizeServiceBaseUrl } from "../lib/open-source-runtime.js";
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
function internalQuery(query) {
  return query.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)?.slice(0, 12) || [];
}
async function searchOwnIndex(db, query) {
  const terms = internalQuery(query);
  if (!terms.length) return [];
  const match = terms.map((term) => `"${term.replace(/"/g, "")}"`).join(" OR ");
  const result = await db.prepare(`
    SELECT d.title, d.url, d.domain, d.published_at AS publishedDate,
      snippet(search_documents_fts, 1, '⟦', '⟧', ' … ', 22) AS content,
      bm25(search_documents_fts) AS score
    FROM search_documents_fts
    JOIN search_documents d ON d.id = search_documents_fts.rowid
    WHERE search_documents_fts MATCH ?
    ORDER BY score
    LIMIT 5
  `).bind(match).all();
  return (result.results || []).map((row) => ({
    title: String(row.title || "").slice(0, 240),
    url: String(row.url || ""),
    content: String(row.content || "").slice(0, 1400),
    publishedDate: String(row.publishedDate || "").slice(0, 80)
  })).filter((item) => /^https:\/\//i.test(item.url));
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

  // Prefer CreatorFlow's own index when it has matching documents. An empty
  // index must not block configured live providers such as Tavily or Google.
  let ownIndexAvailable = false;
  const providerFailures = [];
  if (env.SEARCH_DB) {
    try {
      const results = await searchOwnIndex(env.SEARCH_DB, query);
      ownIndexAvailable = true;
      if (results.length) {
        return reply({ provider: "CreatorFlow Search", results, indexStatus: "ready" }, 200, origin);
      }
    } catch {
      // Continue to a configured external provider if the private index is unavailable.
    }
  }

  // Optional provider fallbacks remain disabled unless an operator configures one.
  if (env.OSS_ONLY !== "true" && env.TAVILY_API_KEY) {
    try {
      const response = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Authorization": `Bearer ${env.TAVILY_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ query, search_depth: "basic", max_results: 5, include_answer: false }),
        signal: AbortSignal.timeout(12000)
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        const results = normalizeTavilyResults(data.results);
        if (results.length) return reply({ provider: "Tavily", results }, 200, origin);
        providerFailures.push("Tavily returned no usable results.");
      } else {
        providerFailures.push(response.status === 429 ? "Tavily usage limit reached." : "Tavily returned an error.");
      }
    } catch {
      providerFailures.push("Tavily could not be reached.");
    }
  }

  const googleKey = env.GOOGLE_SEARCH_API_KEY || env.GOOGLE_CSE_API_KEY;
  const googleEngine = env.GOOGLE_SEARCH_ENGINE_ID || env.GOOGLE_CSE_ID;
  if (env.OSS_ONLY !== "true" && googleKey && googleEngine) {
    try {
      const url = new URL("https://www.googleapis.com/customsearch/v1");
      url.searchParams.set("key", googleKey);
      url.searchParams.set("cx", googleEngine);
      url.searchParams.set("q", query);
      url.searchParams.set("num", "5");
      const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        const results = normalizeGoogleResults(data.items);
        if (results.length) return reply({ provider: "Google Programmable Search", results }, 200, origin);
        providerFailures.push("Google Search returned no usable results.");
      } else {
        providerFailures.push("Google Search returned an error; check its key, engine ID, and quota.");
      }
    } catch {
      providerFailures.push("Google Search could not be reached.");
    }
  }

  if (env.SEARXNG_BASE_URL) {
    try {
      const base = normalizeServiceBaseUrl(env.SEARXNG_BASE_URL);
      const url = new URL(base + "/search");
      url.searchParams.set("format", "json");
      url.searchParams.set("q", query);
      const searchHeaders = { Accept: "application/json" };
      if (env.SEARXNG_ACCESS_CLIENT_ID && env.SEARXNG_ACCESS_CLIENT_SECRET) {
        searchHeaders["CF-Access-Client-Id"] = env.SEARXNG_ACCESS_CLIENT_ID;
        searchHeaders["CF-Access-Client-Secret"] = env.SEARXNG_ACCESS_CLIENT_SECRET;
      }
      const response = await fetch(url, { headers: searchHeaders, redirect: "error", signal: AbortSignal.timeout(10000) });
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        const results = normalizeSearxResults(data.results);
        if (results.length) return reply({ provider: "Self-hosted SearXNG", results }, 200, origin);
        providerFailures.push("SearXNG returned no usable results.");
      } else {
        providerFailures.push("SearXNG returned an error.");
      }
    } catch {
      providerFailures.push("SearXNG could not be reached.");
    }
  }

  if (ownIndexAvailable && !providerFailures.length) {
    return reply({
      provider: "CreatorFlow Search",
      results: [],
      indexStatus: "warming_up",
      message: "The private search index has no matching documents yet, and no live search provider is configured."
    }, 200, origin);
  }
  if (providerFailures.length) {
    return reply({
      error: "All configured live search providers failed or returned no usable sources.",
      code: "SEARCH_PROVIDERS_UNAVAILABLE",
      provider_failures: providerFailures
    }, 502, origin);
  }
  return reply({ error: "CreatorFlow Search is not connected to a working index or live provider.", code: "SEARCH_NOT_CONFIGURED" }, 503, origin);
}
