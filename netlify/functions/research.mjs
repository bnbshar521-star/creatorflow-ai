// Server-side Tavily search proxy. Keep TAVILY_API_KEY in Netlify environment variables.
const allowedOrigin = process.env.CREATORFLOW_ALLOWED_ORIGIN;
const corsHeaders = allowedOrigin ? {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
} : {};

const reply = (statusCode, body) => ({
  statusCode,
  headers: {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    ...corsHeaders
  },
  body: JSON.stringify(body)
});

const cleanText = (value, maxLength) =>
  String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);

export async function handler(event) {
  const origin = event.headers?.origin || event.headers?.Origin;
  if (allowedOrigin && origin && origin !== allowedOrigin) {
    return reply(403, { error: "Origin not allowed." });
  }
  if (event.httpMethod === "OPTIONS") return reply(204, {});
  if (event.httpMethod !== "POST") return reply(405, { error: "Method not allowed" });

  const key = process.env.TAVILY_API_KEY;
  if (!key) return reply(503, {
    error: "Web search is not configured. Add TAVILY_API_KEY to the Netlify environment and redeploy."
  });

  let input;
  try { input = JSON.parse(event.body || "{}"); }
  catch { return reply(400, { error: "Invalid JSON body" }); }

  const query = cleanText(input.query, 400);
  if (query.length < 3) return reply(400, { error: "Enter a search query with at least 3 characters." });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);
  try {
    const upstream = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + key,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        query,
        search_depth: "basic",
        max_results: 5,
        chunks_per_source: 2,
        include_published_date: true,
        include_answer: false,
        include_raw_content: false,
        safe_search: true
      }),
      signal: controller.signal
    });
    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const detail = payload.detail?.error || payload.error || "The search provider request failed.";
      return reply(upstream.status === 401 ? 502 : upstream.status, { error: cleanText(detail, 240) });
    }

    const results = (Array.isArray(payload.results) ? payload.results : [])
      .slice(0, 5)
      .map((item) => {
        let url = "";
        try {
          const parsed = new URL(item.url);
          if (parsed.protocol === "https:" || parsed.protocol === "http:") url = parsed.href;
        } catch { /* omit invalid source URL */ }
        return {
          title: cleanText(item.title, 240),
          url,
          content: cleanText(item.content, 1400),
          publishedDate: cleanText(item.published_date, 80) || null
        };
      })
      .filter((item) => item.url && item.title && item.content);

    return reply(200, { query, results });
  } catch (error) {
    return reply(502, {
      error: error?.name === "AbortError" ? "Web search timed out. Please try again." : "Could not reach the web search provider."
    });
  } finally {
    clearTimeout(timeout);
  }
}
