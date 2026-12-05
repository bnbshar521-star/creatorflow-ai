const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";
const MAX_SITEMAP_BYTES = 500_000;
const MAX_HTML_BYTES = 900_000;
const MAX_TEXT_CHARS = 18_000;
const MAX_PAGES_PER_RUN = 10;

function responseHeaders(origin = "") {
  const allowed = origin === ALLOWED_ORIGIN || /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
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
  return new Response(JSON.stringify(data), { status, headers: responseHeaders(origin) });
}
async function googleUser(request) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token || token.length > 8192) return { error: "Sign in with Google first.", status: 401 };
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000)
    });
  } catch { return { error: "Could not verify your sign-in.", status: 503 }; }
  if (!response.ok) return { error: "Your session is invalid or expired.", status: 401 };
  const user = await response.json().catch(() => null);
  const google = user?.app_metadata?.provider === "google" ||
    user?.identities?.some((identity) => identity.provider === "google");
  return user?.id && google ? { user } : { error: "CreatorFlow accepts Google accounts only.", status: 403 };
}
function safePublicUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
      host.endsWith(".internal") || host === "metadata.google.internal" ||
      /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) return null;
  url.hash = "";
  return url;
}
function decodeEntities(value) {
  return value.replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(0x10ffff, Number(n) || 0)));
}
function robotsAllows(text, pathname) {
  const lines = text.split(/\r?\n/);
  let applies = false;
  let hasAgent = false;
  const rules = [];
  for (const raw of lines) {
    const line = raw.split("#")[0].trim();
    if (!line || !line.includes(":")) continue;
    const i = line.indexOf(":");
    const key = line.slice(0, i).trim().toLowerCase();
    const value = line.slice(i + 1).trim();
    if (key === "user-agent") {
      if (hasAgent && rules.length) break;
      hasAgent = true;
      applies = value === "*" || /creatorflow/i.test(value);
    } else if (applies && key === "disallow" && value) rules.push(value);
  }
  return !rules.some((rule) => pathname.startsWith(rule));
}
function extractPage(html, url) {
  const title = decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || url.hostname)
    .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).slice(0, 240);
  const description = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)?.[1] || "";
  const main = html.match(/<(main|article)[^>]*>([\s\S]*?)<\/\1>/i)?.[2] || html;
  const text = decodeEntities(main
    .replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe|template)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "))
    .trim().slice(0, MAX_TEXT_CHARS);
  return { title, content: (decodeEntities(description) + " " + text).trim().slice(0, MAX_TEXT_CHARS) };
}
async function fetchRobots(origin) {
  const response = await fetch(new URL("/robots.txt", origin), {
    headers: { "User-Agent": "CreatorFlowBot/1.0 (+https://creatorflow-ai-at6.pages.dev/bot)" },
    redirect: "manual",
    signal: AbortSignal.timeout(7000)
  });
  if (response.status >= 300 && response.status < 400) throw new Error("ROBOTS_REDIRECT");
  if (response.status >= 400 && response.status !== 404) throw new Error("ROBOTS_UNAVAILABLE");
  return response.ok ? (await response.text()).slice(0, 100_000) : "";
}
async function indexPage(db, url, robots) {
  if (!robotsAllows(robots, url.pathname)) return { url: url.href, status: "blocked_by_robots" };
  const response = await fetch(url, {
    headers: { "User-Agent": "CreatorFlowBot/1.0 (+https://creatorflow-ai-at6.pages.dev/bot)", Accept: "text/html" },
    redirect: "manual",
    signal: AbortSignal.timeout(10000)
  });
  if (response.status >= 300 && response.status < 400) return { url: url.href, status: "redirect_skipped" };
  if (!response.ok) return { url: url.href, status: `http_${response.status}` };
  if (!(response.headers.get("content-type") || "").toLowerCase().includes("text/html"))
    return { url: url.href, status: "not_html" };
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > MAX_HTML_BYTES) return { url: url.href, status: "too_large" };
  const html = (await response.text()).slice(0, MAX_HTML_BYTES);
  const page = extractPage(html, url);
  if (page.content.length < 80) return { url: url.href, status: "no_readable_text" };
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(page.title + "\n" + page.content));
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  await db.prepare(`
    INSERT INTO search_documents (url, domain, title, content, published_at, fetched_at, content_hash)
    VALUES (?, ?, ?, ?, NULL, CURRENT_TIMESTAMP, ?)
    ON CONFLICT(url) DO UPDATE SET domain=excluded.domain, title=excluded.title,
      content=excluded.content, fetched_at=CURRENT_TIMESTAMP, content_hash=excluded.content_hash
  `).bind(url.href, url.hostname, page.title, page.content, hash).run();
  return { url: url.href, title: page.title, status: "indexed" };
}
export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: responseHeaders(request.headers.get("Origin") || "") });
}
export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  if (origin && origin !== ALLOWED_ORIGIN && !/^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin))
    return json({ error: "Origin not allowed." }, 403, origin);
  if (!env.SEARCH_DB) return json({ error: "Search database is not connected." }, 503, origin);
  const auth = await googleUser(request);
  if (auth.error) return json({ error: auth.error }, auth.status, origin);

  // Deliberately disabled until the owner configures a private allowlist in Pages secrets.
  const admins = String(env.SEARCH_CRAWL_ADMIN_EMAILS || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  const email = String(auth.user.email || "").toLowerCase();
  if (!admins.length || !email || !admins.includes(email))
    return json({ error: "Sitemap crawling is restricted to configured CreatorFlow administrators." }, 403, origin);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON." }, 400, origin); }
  const sitemapUrl = safePublicUrl(body?.sitemapUrl);
  if (!sitemapUrl) return json({ error: "Provide a public HTTPS sitemap URL." }, 400, origin);
  try {
    const robots = await fetchRobots(sitemapUrl.origin);
    if (!robotsAllows(robots, sitemapUrl.pathname))
      return json({ error: "The site's robots.txt does not allow this sitemap." }, 403, origin);
    const sitemapResponse = await fetch(sitemapUrl, {
      headers: { "User-Agent": "CreatorFlowBot/1.0 (+https://creatorflow-ai-at6.pages.dev/bot)", Accept: "application/xml,text/xml" },
      redirect: "manual",
      signal: AbortSignal.timeout(10000)
    });
    if (sitemapResponse.status >= 300 && sitemapResponse.status < 400)
      return json({ error: "Redirected sitemaps are not supported; submit the final HTTPS URL." }, 409, origin);
    if (!sitemapResponse.ok) return json({ error: `Sitemap returned HTTP ${sitemapResponse.status}.` }, 502, origin);
    const type = (sitemapResponse.headers.get("content-type") || "").toLowerCase();
    if (!type.includes("xml") && !type.includes("text/plain"))
      return json({ error: "The submitted sitemap is not XML." }, 415, origin);
    const declared = Number(sitemapResponse.headers.get("content-length") || 0);
    if (declared > MAX_SITEMAP_BYTES) return json({ error: "Sitemap is too large." }, 413, origin);
    const xml = (await sitemapResponse.text()).slice(0, MAX_SITEMAP_BYTES);
    if (/<sitemapindex[\s>]/i.test(xml))
      return json({ error: "Nested sitemap indexes are not supported yet. Submit a sitemap containing page URLs." }, 422, origin);
    const locs = [...xml.matchAll(/<loc[^>]*>([\s\S]*?)<\/loc>/gi)]
      .map((m) => decodeEntities(m[1].trim())).filter(Boolean);
    const urls = [];
    const seen = new Set();
    for (const raw of locs) {
      const url = safePublicUrl(raw);
      if (!url || url.origin !== sitemapUrl.origin || seen.has(url.href)) continue;
      seen.add(url.href);
      urls.push(url);
      if (urls.length >= MAX_PAGES_PER_RUN) break;
    }
    if (!urls.length) return json({ error: "No eligible same-site HTTPS page URLs were found in this sitemap." }, 422, origin);
    const results = [];
    for (const url of urls) {
      try { results.push(await indexPage(env.SEARCH_DB, url, robots)); }
      catch { results.push({ url: url.href, status: "fetch_failed" }); }
    }
    return json({
      ok: true,
      provider: "CreatorFlow Search",
      submitted: urls.length,
      indexed: results.filter((r) => r.status === "indexed").length,
      results,
      note: "Each run processes at most 10 same-site pages and obeys robots.txt."
    }, 200, origin);
  } catch (error) {
    const message = error?.message === "ROBOTS_REDIRECT" || error?.message === "ROBOTS_UNAVAILABLE"
      ? "The site's robots policy could not be checked safely; crawling was paused."
      : "The sitemap could not be fetched or processed.";
    return json({ error: message }, 503, origin);
  }
}
