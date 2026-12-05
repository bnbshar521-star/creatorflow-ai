const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";
const MAX_HTML_BYTES = 900_000;
const MAX_TEXT_CHARS = 18_000;

function cors(origin = "") {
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
  return new Response(JSON.stringify(data), { status, headers: cors(origin) });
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
      /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) return null;
  url.hash = "";
  return url;
}
function decodeEntities(text) {
  return text.replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(0x10ffff, Number(n) || 0)));
}
function extractPage(html, url) {
  const title = decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || url.hostname)
    .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).slice(0, 240);
  const description = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)?.[1] || "";
  const main = html.match(/<(main|article)[^>]*>([\s\S]*?)<\/\1>/i)?.[2] || html;
  const text = decodeEntities(main
    .replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe|template)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " "))
    .trim().slice(0, MAX_TEXT_CHARS);
  return { title, content: (decodeEntities(description) + " " + text).trim().slice(0, MAX_TEXT_CHARS) };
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
export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: cors(request.headers.get("Origin") || "") });
}
export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  if (origin && origin !== ALLOWED_ORIGIN && !/^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin))
    return json({ error: "Origin not allowed." }, 403, origin);
  if (!env.SEARCH_DB) return json({ error: "CreatorFlow Search database is not connected." }, 503, origin);
  const auth = await googleUser(request);
  if (auth.error) return json({ error: auth.error }, auth.status, origin);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON." }, 400, origin); }
  const url = safePublicUrl(body?.url);
  if (!url) return json({ error: "Only public HTTPS web pages can be indexed." }, 400, origin);

  // Respect the site's robots.txt before fetching its page.
  try {
    const robotsUrl = new URL("/robots.txt", url.origin);
    const robotsResponse = await fetch(robotsUrl, {
      headers: { "User-Agent": "CreatorFlowBot/1.0 (+https://creatorflow-ai-at6.pages.dev/bot)" },
      redirect: "manual",
      signal: AbortSignal.timeout(7000)
    });
    if (robotsResponse.status >= 300 && robotsResponse.status < 400)
      return json({ error: "Robots policy could not be checked because the site redirects it." }, 409, origin);
    if (robotsResponse.ok) {
      const robotsText = (await robotsResponse.text()).slice(0, 100_000);
      if (!robotsAllows(robotsText, url.pathname))
        return json({ error: "This website's robots.txt does not allow CreatorFlow to index this page." }, 403, origin);
    } else if (robotsResponse.status >= 500) {
      return json({ error: "The website's robots policy is temporarily unavailable; indexing was paused." }, 503, origin);
    }
  } catch {
    return json({ error: "Could not check the website's robots.txt; indexing was paused." }, 503, origin);
  }

  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "CreatorFlowBot/1.0 (+https://creatorflow-ai-at6.pages.dev/bot)", Accept: "text/html" },
      redirect: "manual",
      signal: AbortSignal.timeout(12000)
    });
    if (response.status >= 300 && response.status < 400)
      return json({ error: "Redirected pages are not indexed yet. Submit the final HTTPS address." }, 409, origin);
    if (!response.ok) return json({ error: `The website returned HTTP ${response.status}.` }, 502, origin);
    const type = response.headers.get("content-type") || "";
    if (!type.toLowerCase().includes("text/html")) return json({ error: "Only HTML pages can be indexed." }, 415, origin);
    const declared = Number(response.headers.get("content-length") || 0);
    if (declared > MAX_HTML_BYTES) return json({ error: "This page is too large to index." }, 413, origin);
    const html = (await response.text()).slice(0, MAX_HTML_BYTES);
    const page = extractPage(html, url);
    if (page.content.length < 80) return json({ error: "The page did not contain enough readable text." }, 422, origin);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(page.title + "\n" + page.content));
    const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    await env.SEARCH_DB.prepare(`
      INSERT INTO search_documents (url, domain, title, content, published_at, fetched_at, content_hash)
      VALUES (?, ?, ?, ?, NULL, CURRENT_TIMESTAMP, ?)
      ON CONFLICT(url) DO UPDATE SET
        domain=excluded.domain, title=excluded.title, content=excluded.content,
        fetched_at=CURRENT_TIMESTAMP, content_hash=excluded.content_hash
    `).bind(url.href, url.hostname, page.title, page.content, hash).run();
    return json({ ok: true, provider: "CreatorFlow Search", indexed: true, title: page.title, url: url.href }, 200, origin);
  } catch {
    return json({ error: "The page could not be fetched or indexed. Please try again later." }, 502, origin);
  }
}
