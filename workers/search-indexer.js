const SOURCE_DEFAULTS = [
  { name: "The Verge", feed_url: "https://www.theverge.com/rss/index.xml", domains: ["theverge.com"] },
  { name: "TechCrunch", feed_url: "https://techcrunch.com/feed/", domains: ["techcrunch.com"] },
  { name: "Ars Technica", feed_url: "https://feeds.arstechnica.com/arstechnica/index", domains: ["arstechnica.com"] },
  { name: "MIT Technology Review", feed_url: "https://www.technologyreview.com/feed/", domains: ["technologyreview.com"] },
  { name: "Cloudflare Blog", feed_url: "https://blog.cloudflare.com/rss/", domains: ["blog.cloudflare.com", "cloudflare.com"] }
];

const MAX_FEED_BYTES = 350000;
const MAX_ARTICLE_BYTES = 1200000;
const MAX_ARTICLES_PER_SOURCE = 3;
const MAX_TOTAL_ARTICLES = 15;
const MAX_AGE_DAYS = 180;

export async function fetchWithProviderLease(env, provider, input, init = {}, fetchImpl = fetch) {
  const gateway = env?.SEARCH_GATEWAY;
  if (!gateway || typeof gateway.fetch !== "function") throw new Error("SEARCH_GATEWAY binding is required for scheduled indexing");
  let lease;
  const leaseResponse = await gateway.fetch("https://search-gateway.internal/lease", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider, ttlMs: 15000 })
  });
  const leaseData = await leaseResponse.json().catch(() => ({}));
  if (!leaseResponse.ok || !leaseData?.ok || !leaseData?.leaseId) {
    const error = new Error("Shared provider capacity unavailable");
    error.code = "PROVIDER_CAPACITY";
    throw error;
  }
  lease = leaseData;
  try {
    return await fetchImpl(input, init);
  } finally {
    try {
      await gateway.fetch("https://search-gateway.internal/release", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, shard: lease.shard, leaseId: lease.leaseId })
      });
    } catch { /* Lease expiry is the recovery safety net if release is unavailable. */ }
  }
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const count = Math.max(1, Math.min(items.length, Number(limit) || 1));
  await Promise.all(Array.from({ length: count }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }));
  return results;
}

function decode(value = "") {
  return String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}
function plain(html = "") {
  return decode(String(html).replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).trim();
}
function tagValue(xml, tag) {
  const re = new RegExp("<(?:[\\w-]+:)?" + tag + "\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w-]+:)?" + tag + ">", "i");
  return decode(xml.match(re)?.[1]?.trim() || "");
}
function parseFeed(xml, base) {
  const entries = [];
  const blocks = String(xml).match(/<(?:item|entry)\b[^>]*>[\s\S]*?<\/(?:item|entry)>/gi) || [];
  for (const block of blocks) {
    const title = plain(tagValue(block, "title")).slice(0, 240);
    let rawLink = tagValue(block, "link");
    if (!rawLink) rawLink = block.match(/<link\b[^>]*href=["']([^"']+)["']/i)?.[1] || "";
    let url;
    try { url = new URL(rawLink, base); } catch { continue; }
    const dateRaw = tagValue(block, "pubDate") || tagValue(block, "published") || tagValue(block, "updated") || tagValue(block, "date");
    const publishedAt = Date.parse(dateRaw);
    if (!title || url.protocol !== "https:" || !Number.isFinite(publishedAt)) continue;
    if (!entries.some(x => x.url === url.href)) entries.push({ title, url: url.href, publishedAt });
    if (entries.length >= 12) break;
  }
  return entries;
}
function withinDomains(host, domains) {
  const h = host.toLowerCase();
  return domains.some(d => h === d || h.endsWith("." + d));
}
async function boundedText(response, limit) {
  const length = Number(response.headers.get("content-length") || 0);
  if (length && length > limit) throw new Error("response_too_large");
  const text = await response.text();
  if (text.length > limit) throw new Error("response_too_large");
  return text;
}
async function robotsAllows(url, cache, env) {
  const origin = url.origin;
  if (cache.has(origin)) return cache.get(origin);
  let allowed = true;
  try {
    const response = await fetchWithProviderLease(env, "publisher:" + url.hostname.toLowerCase(), origin + "/robots.txt", {
      headers: { "User-Agent": "CreatorFlowSearchIndexer/1.0 (+https://creatorflow-ai-at6.pages.dev)" },
      signal: AbortSignal.timeout(5000)
    });
    if (response.ok) {
      const text = (await response.text()).slice(0, 100000);
      let applies = false;
      for (const line of text.split(/\r?\n/)) {
        const clean = line.split("#")[0].trim();
        if (!clean) continue;
        const match = clean.match(/^([^:]+):\s*(.*)$/);
        if (!match) continue;
        const key = match[1].toLowerCase();
        const value = match[2].trim();
        if (key === "user-agent") applies = value === "*" || /creatorflowsearchindexer/i.test(value);
        if (key === "disallow" && applies && value && (url.pathname + url.search).startsWith(value)) allowed = false;
      }
    }
  } catch {
    // If robots.txt cannot be read, do not crawl that publisher in this run.
    allowed = false;
  }
  cache.set(origin, allowed);
  return allowed;
}
function meta(html, key) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const name = tag.match(/\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i)?.[1];
    const content = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1];
    if (name?.toLowerCase() === key.toLowerCase() && content) return decode(content);
  }
  return "";
}
function publishedDate(html) {
  const values = [
    meta(html, "article:published_time"), meta(html, "datePublished"),
    meta(html, "pubdate"), meta(html, "date"), meta(html, "DC.date.issued"),
    ...[...html.matchAll(/"datePublished"\s*:\s*"([^"]+)"/gi)].map(m => m[1])
  ];
  for (const value of values) if (Number.isFinite(Date.parse(value))) return new Date(value).toISOString();
  return "";
}
function articleBody(html) {
  const cleaned = html.replace(/<(script|style|noscript|svg|nav|footer|header|form)[^>]*>[\s\S]*?<\/\1>/gi, " ");
  const match = cleaned.match(/<(?:article|main)\b[^>]*>([\s\S]*?)<\/(?:article|main)>/i);
  return plain(match?.[1] || cleaned).slice(0, 6000);
}
async function fetchArticle(entry, source, robotsCache, env) {
  let url;
  try { url = new URL(entry.url); } catch { return null; }
  if (url.protocol !== "https:" || !withinDomains(url.hostname, source.domains)) return null;
  if (!(await robotsAllows(url, robotsCache, env))) return null;
  try {
    const response = await fetchWithProviderLease(env, "publisher:" + url.hostname.toLowerCase(), url.href, {
      redirect: "follow",
      headers: {
        "Accept": "text/html,application/xhtml+xml",
        "User-Agent": "Mozilla/5.0 (compatible; CreatorFlowSearchIndexer/1.0; +https://creatorflow-ai-at6.pages.dev)"
      },
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok || !/text\/html|application\/xhtml/i.test(response.headers.get("content-type") || "")) return null;
    const finalUrl = new URL(response.url || url.href);
    if (finalUrl.protocol !== "https:" || !withinDomains(finalUrl.hostname, source.domains)) return null;
    const html = await boundedText(response, MAX_ARTICLE_BYTES);
    const content = articleBody(html);
    const date = publishedDate(html);
    const dateMs = Date.parse(date);
    if (content.length < 300 || !date || !Number.isFinite(dateMs)) return null;
    const now = Date.now();
    if (dateMs > now + 86400000 || now - dateMs > MAX_AGE_DAYS * 86400000) return null;
    const title = plain(meta(html, "og:title") || meta(html, "twitter:title") || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || entry.title).slice(0, 240);
    return { title, url: finalUrl.href, domain: finalUrl.hostname.toLowerCase(), content, published_at: date, fetched_at: new Date(now).toISOString() };
  } catch {
    return null;
  }
}
async function ensureSources(db) {
  const statements = SOURCE_DEFAULTS.map(s => db.prepare(
    "INSERT INTO search_sources (name, feed_url, allowed_domains, enabled) VALUES (?, ?, ?, 1) ON CONFLICT(feed_url) DO UPDATE SET name=excluded.name, allowed_domains=excluded.allowed_domains"
  ).bind(s.name, s.feed_url, JSON.stringify(s.domains)));
  await db.batch(statements);
}
async function indexSource(db, source, robotsCache, env) {
  let feedResponse;
  try {
    feedResponse = await fetchWithProviderLease(env, "publisher:" + new URL(source.feed_url).hostname.toLowerCase(), source.feed_url, {
      headers: { "Accept": "application/rss+xml,application/atom+xml,application/xml,text/xml" },
      signal: AbortSignal.timeout(8000)
    });
    if (!feedResponse.ok) throw new Error("feed_http_" + feedResponse.status);
    const xml = await boundedText(feedResponse, MAX_FEED_BYTES);
    const entries = parseFeed(xml, source.feed_url)
      .filter(x => Date.now() - x.publishedAt <= MAX_AGE_DAYS * 86400000 && x.publishedAt <= Date.now() + 86400000)
      .slice(0, MAX_ARTICLES_PER_SOURCE);
    const articleResults = await mapLimit(entries, 2, entry => fetchArticle(entry, source, robotsCache, env));
    const verified = articleResults.filter(Boolean);
    if (verified.length) {
      const statements = [];
      for (const item of verified) {
        const contentHash = await hashText(item.title + "\\n" + item.content);
        statements.push(db.prepare(
          "INSERT INTO search_documents (url, domain, title, content, published_at, fetched_at, content_hash) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(url) DO UPDATE SET domain=excluded.domain,title=excluded.title,content=excluded.content,published_at=excluded.published_at,fetched_at=excluded.fetched_at,content_hash=excluded.content_hash"
        ).bind(item.url, item.domain, item.title, item.content, item.published_at, item.fetched_at, contentHash));
      }
      await db.batch(statements);
    }
    await db.prepare("UPDATE search_sources SET last_fetched_at=?, last_success_at=?, last_error=NULL, last_indexed_count=? WHERE id=?")
      .bind(new Date().toISOString(), new Date().toISOString(), verified.length, source.id).run();
    return { source: source.name, discovered: entries.length, indexed: verified.length };
  } catch (error) {
    await db.prepare("UPDATE search_sources SET last_fetched_at=?, last_error=? WHERE id=?")
      .bind(new Date().toISOString(), String(error?.message || error).slice(0, 240), source.id).run();
    return { source: source.name, error: String(error?.message || error).slice(0, 160) };
  }
}
async function hashText(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function runIndex(env, scheduledAt) {
  const db = env.SEARCH_DB;
  if (!db) throw new Error("SEARCH_DB binding is missing");
  await ensureSources(db);
  const sources = await db.prepare("SELECT id,name,feed_url,allowed_domains FROM search_sources WHERE enabled=1 ORDER BY COALESCE(last_fetched_at,'1970-01-01') ASC LIMIT 5").all();
  const robotsCache = new Map();
  const rows = (sources.results || []).slice(0, Math.ceil(MAX_TOTAL_ARTICLES / MAX_ARTICLES_PER_SOURCE));
  const results = await mapLimit(rows, 3, row => {
    const source = { ...row, domains: JSON.parse(row.allowed_domains || "[]") };
    return indexSource(db, source, robotsCache, env);
  });
  const total = results.reduce((sum, result) => sum + Number(result.indexed || 0), 0);
  await db.prepare("INSERT INTO search_ingestion_runs (scheduled_at, sources_checked, documents_indexed, summary_json) VALUES (?, ?, ?, ?)")
    .bind(scheduledAt || new Date().toISOString(), results.length, total, JSON.stringify(results).slice(0, 4000)).run();
  return { sources_checked: results.length, documents_indexed: total, results };
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runIndex(env, new Date(controller.scheduledTime).toISOString()));
  }
};
