// Cloudflare Pages Function: authenticated live web research.
// Configure TAVILY_API_KEY as a Pages secret. Never expose it to browser code.
const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";

function cors(origin = "") {
  const allowed = origin === ALLOWED_ORIGIN ||
    /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  };
}
function json(data, status, origin) {
  return new Response(JSON.stringify(data), { status, headers: cors(origin) });
}
function cleanText(value, maxLength) {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
}
export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: cors(request.headers.get("Origin") || "") });
}
export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  const allowedOrigin = origin === ALLOWED_ORIGIN ||
    /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  if (origin && !allowedOrigin) return json({ error: "Origin not allowed." }, 403, origin);

  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token || token.length > 8192) {
    return json({ error: "Please sign in with Google to search the web.", code: "AUTH_REQUIRED" }, 401, origin);
  }
  try {
    const authResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { "apikey": SUPABASE_PUBLISHABLE_KEY, "Authorization": `Bearer ${token}` }
    });
    if (!authResponse.ok) return json({ error: "Your session is invalid or expired. Sign in again.", code: "AUTH_INVALID" }, 401, origin);
    const user = await authResponse.json();
    const googleUser = user?.app_metadata?.provider === "google" ||
      (Array.isArray(user?.identities) && user.identities.some((identity) => identity.provider === "google"));
    if (!user?.id || !googleUser) return json({ error: "A Google account is required.", code: "GOOGLE_ONLY" }, 403, origin);
  } catch {
    return json({ error: "Could not verify your sign-in. Try again.", code: "AUTH_VERIFY_FAILED" }, 503, origin);
  }

  if (!env.TAVILY_API_KEY) {
    return json({ error: "Live search is not configured yet. Add TAVILY_API_KEY to Cloudflare Pages secrets.", code: "SEARCH_NOT_CONFIGURED" }, 503, origin);
  }
  let input;
  try { input = await request.json(); } catch { return json({ error: "Invalid JSON request." }, 400, origin); }
  const query = cleanText(input?.query, 400);
  if (query.length < 3) return json({ error: "Enter a search query with at least 3 characters." }, 400, origin);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);
  try {
    const upstream = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Authorization": "Bearer " + env.TAVILY_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        query, search_depth: "basic", max_results: 5, chunks_per_source: 2,
        include_published_date: true, include_answer: false, include_raw_content: false, safe_search: true
      }),
      signal: controller.signal
    });
    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const detail = payload.detail?.error || payload.error || "The search provider request failed.";
      return json({ error: cleanText(detail, 240), code: "SEARCH_PROVIDER_ERROR" }, upstream.status === 429 ? 429 : 502, origin);
    }
    const results = (Array.isArray(payload.results) ? payload.results : []).slice(0, 5).map((item) => {
      let url = "";
      try {
        const parsed = new URL(item.url);
        if (parsed.protocol === "https:" || parsed.protocol === "http:") url = parsed.href;
      } catch {}
      return {
        title: cleanText(item.title, 240),
        url,
        content: cleanText(item.content, 1400),
        publishedDate: cleanText(item.published_date, 80) || null
      };
    }).filter((item) => item.url && item.title && item.content);
    return json({ query, results, provider: "Tavily", research_status: results.length ? "complete" : "no_results" }, 200, origin);
  } catch (error) {
    return json({
      error: error?.name === "AbortError" ? "Web search timed out. Please try again." : "Could not reach the web search provider.",
      code: "SEARCH_UNAVAILABLE"
    }, 502, origin);
  } finally {
    clearTimeout(timeout);
  }
}
