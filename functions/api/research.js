const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";


import { createSearchProviderGateway } from "../lib/search-provider-gateway.js";

// Per-isolate provider guard. This is not a distributed/global quota.
const SEARCH_PROVIDER_CONCURRENCY = 2;
const providerGateway = createSearchProviderGateway({ failureLimit: 3, cooldownMs: 30000 });
let activeSharedSearchGateway = null;

class SharedProviderCapacityError extends Error {
  constructor(message) {
    super(message);
    this.code = "PROVIDER_CAPACITY";
  }
}

async function runProviderPool(tasks, concurrency = SEARCH_PROVIDER_CONCURRENCY) {
  const guardedTasks = tasks.map(task => ({
    name: task.name,
    run: async () => {
      if (!activeSharedSearchGateway) return task.run();
      let lease;
      try {
        const response = await activeSharedSearchGateway.fetch("https://search-gateway.internal/lease", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ provider: task.name, ttlMs: 15000 })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data?.ok) {
          throw new SharedProviderCapacityError("Shared provider capacity is busy or unavailable.");
        }
        lease = data;
      } catch (error) {
        if (error?.code === "PROVIDER_CAPACITY") throw error;
        throw new SharedProviderCapacityError("Shared provider gateway could not reserve capacity.");
      }
      try {
        return await task.run();
      } finally {
        if (lease?.leaseId) {
          try {
            await activeSharedSearchGateway.fetch("https://search-gateway.internal/release", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ provider: task.name, shard: lease.shard, leaseId: lease.leaseId })
            });
          } catch { /* Lease expiry is the safety net if release cannot reach the gateway. */ }
        }
      }
    }
  }));
  return providerGateway.run(guardedTasks, { concurrency });
}
async function getPublicSearxInstances(limit = 2) {
  if (publicSearxRegistryCache.expiresAt > Date.now()) {
    return publicSearxRegistryCache.instances.slice(0, limit);
  }
  const response = await fetch("https://searx.space/data/instances.json", {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(6000)
  });
  if (!response.ok) throw new Error("SearXNG registry HTTP " + response.status);
  const registry = await response.json();
  const instances = Object.entries(registry?.instances || {})
    .filter(([base, info]) => {
      try {
        return new URL(base).protocol === "https:" && info?.main === true &&
          info?.http?.status_code === 200 &&
          Number(info?.timing?.search?.success_percentage || 0) >= 70 &&
          Number(info?.uptime?.uptimeWeek || 0) >= 90;
      } catch { return false; }
    })
    .sort((a, b) =>
      Number(b[1]?.timing?.search?.success_percentage || 0) - Number(a[1]?.timing?.search?.success_percentage || 0) ||
      Number(b[1]?.uptime?.uptimeWeek || 0) - Number(a[1]?.uptime?.uptimeWeek || 0)
    )
    .slice(0, 12)
    .map(([base]) => base.replace(/\/+$/, ""));
  publicSearxRegistryCache = { expiresAt: Date.now() + 10 * 60 * 1000, instances };
  return instances.slice(0, limit);
}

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

function parseSearxHtml(html) {
  const results = [];
  const source = String(html || "");
  // SearXNG's normal HTML result cards work even when an instance disables JSON.
  const cards = source.matchAll(/<(?:article|div)\b([^>]*\bclass\s*=\s*["'][^"']*\bresult\b[^"']*["'][^>]*)>([\s\S]*?)(?=<\/(?:article|div)>)/gi);
  for (const card of cards) {
    const block = card[2] || "";
    const link = block.match(/<h[1-6]\b[^>]*>[\s\S]*?<a\b([^>]*)>([\s\S]*?)<\/a>[\s\S]*?<\/h[1-6]>/i) ||
      block.match(/<a\b([^>]*)>([\s\S]*?)<\/a>/i);
    if (!link) continue;
    const href = link[1].match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!href) continue;
    let url;
    try { url = new URL(decodeHtml(href), "https://searx.space"); } catch { continue; }
    if (!["http:", "https:"].includes(url.protocol)) continue;
    const title = stripHtml(link[2]).slice(0, 240);
    if (!title || results.some((item) => item.url === url.href)) continue;
    const snippet = block.match(/<(?:p|div)\b[^>]*class\s*=\s*["'][^"']*(?:content|result-content)[^"']*["'][^>]*>([\s\S]*?)<\/(?:p|div)>/i)?.[1] || "";
    const date = block.match(/<time\b[^>]*datetime\s*=\s*["']([^"']+)["']/i)?.[1] || "";
    results.push({ title, url: url.href, content: stripHtml(snippet).slice(0, 1400), publishedDate: date });
    if (results.length >= 8) break;
  }
  return results;
}

function normalizeTavilyResults(items) {
  return (Array.isArray(items) ? items : []).slice(0, 5).map((item) => ({
    title: String(item.title || "Untitled source").slice(0, 240),
    url: String(item.url || ""),
    content: String(item.content || item.snippet || "").slice(0, 1400),
    publishedDate: String(item.published_date || item.publishedDate || "").slice(0, 80)
  })).filter((item) => /^https?:\/\//i.test(item.url));
}

function decodeHtml(value) {
  return String(value || "")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}
function stripHtml(value) {
  return decodeHtml(String(value || "")
    .replace(/<script[^>]*>[\s\S]*?script>/gi, " ")
    .replace(/<style[^>]*>[\s\S]*?style>/gi, " ")
    .replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ").trim();
}
function parseDuckDuckGo(html) {
  const results = [];
  const source = String(html || "");
  // Attribute order and wrapper markup vary; inspect result anchors directly.
  const anchors = source.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi);
  for (const match of anchors) {
    const attrs = match[1] || "";
    if (!/\bclass\s*=\s*["'][^"']*(?:result__a|result-link)[^"']*["']/i.test(attrs)) continue;
    const href = attrs.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!href) continue;
    let url = decodeHtml(href);
    try {
      const parsed = new URL(url, "https://duckduckgo.com");
      url = parsed.searchParams.get("uddg") || parsed.href;
      url = decodeURIComponent(url);
      if (!["http:", "https:"].includes(new URL(url).protocol)) continue;
    } catch { continue; }
    const title = stripHtml(match[2]).slice(0, 240);
    if (!title || results.some((item) => item.url === url)) continue;
    results.push({ title, url, content: "", publishedDate: "" });
    if (results.length >= 8) break;
  }
  return results;
}
async function searchDuckDuckGo(query) {
  const endpoints = [
    "https://html.duckduckgo.com/html/",
    "https://lite.duckduckgo.com/lite/"
  ];
  const failures = [];
  for (const endpoint of endpoints) {
    try {
      const url = new URL(endpoint);
      url.searchParams.set("q", query);
      const response = await fetch(url, {
        headers: {
          "Accept": "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9",
          "User-Agent": "Mozilla/5.0 (compatible; CreatorFlowSearch/1.0)"
        },
        signal: AbortSignal.timeout(8000)
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const results = parseDuckDuckGo(await response.text());
      if (results.length) return results;
      failures.push(endpoint + " returned no usable results");
    } catch (error) {
      failures.push(endpoint + ": " + String(error?.message || error));
    }
  }
  throw new Error(failures.join("; ") || "DuckDuckGo returned no usable results.");
}


function parseHtmlSearchResults(html, baseUrl) {
  const results = [];
  const source = String(html || "");
  const anchors = source.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi);
  for (const match of anchors) {
    const attrs = match[1] || "";
    const href = attrs.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!href) continue;
    let url;
    try {
      const decoded = decodeHtml(href);
      const parsed = new URL(decoded, baseUrl);
      const redirected = parsed.searchParams.get("uddg") || parsed.searchParams.get("url") || parsed.searchParams.get("q");
      url = redirected ? new URL(redirected, baseUrl) : parsed;
    } catch { continue; }
    if (!["http:", "https:"].includes(url.protocol)) continue;
    const host = url.hostname.toLowerCase();
    if (/^(www\.)?(bing\.com|search\.brave\.com|mojeek\.com|google\.com|yahoo\.com)$/.test(host)) continue;
    if (/\.(?:js|css|png|jpe?g|gif|svg|ico|pdf|zip)(?:$|\?)/i.test(url.pathname)) continue;
    const title = stripHtml(match[2]).slice(0, 240);
    if (title.length < 8 || results.some(item => item.url === url.href)) continue;
    const parentStart = Math.max(0, match.index - 500);
    const parent = source.slice(parentStart, Math.min(source.length, match.index + match[0].length + 1200));
    const snippetMatch = parent.match(/<(?:p|div)\b[^>]*class\s*=\s*["'][^"']*(?:snippet|caption|description|content)[^"']*["'][^>]*>([\s\S]*?)<\/(?:p|div)>/i);
    results.push({ title, url: url.href, content: stripHtml(snippetMatch?.[1] || "").slice(0, 1200), publishedDate: "" });
    if (results.length >= 8) break;
  }
  return results;
}

function parseGoogleWebResults(html) {
  const results = [];
  const source = String(html || "");
  // Google result titles are commonly rendered as an h3 inside the result link.
  // Consent and challenge pages naturally produce no results and trigger fallback.
  const anchors = source.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi);
  for (const match of anchors) {
    const attrs = match[1] || "";
    const body = match[2] || "";
    if (!/<h3\b/i.test(body)) continue;
    const href = attrs.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!href) continue;
    let url;
    try {
      url = new URL(decodeHtml(href), "https://www.google.com");
      if (/^(?:www\.)?google\./i.test(url.hostname)) {
        const destination = url.searchParams.get("q") || url.searchParams.get("url") || url.searchParams.get("uddg");
        if (!destination) continue;
        url = new URL(destination);
      }
    } catch { continue; }
    if (!["http:", "https:"].includes(url.protocol)) continue;
    const host = url.hostname.toLowerCase();
    if (/(^|\.)google\./i.test(host) || /(^|\.)(?:gstatic|googleusercontent)\.com$/i.test(host)) continue;
    if (/\.(?:js|css|png|jpe?g|gif|svg|ico|pdf|zip)(?:$|\?)/i.test(url.pathname)) continue;
    const title = stripHtml(body.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i)?.[1] || "").slice(0, 240);
    if (title.length < 5 || results.some(item => item.url === url.href)) continue;
    const parentStart = Math.max(0, match.index - 900);
    const parent = source.slice(parentStart, Math.min(source.length, match.index + match[0].length + 1500));
    const snippet = parent.match(/<(?:div|span)\b[^>]*class\s*=\s*["'][^"']*(?:VwiC3b|aCOpRe|yXK7lf|IsZvec)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|span)>/i)?.[1] || "";
    results.push({ title, url: url.href, content: stripHtml(snippet).slice(0, 1200), publishedDate: "" });
    if (results.length >= 8) break;
  }
  return results;
}

async function searchGoogleWebHtml(query) {
  const url = new URL("https://www.google.com/search");
  url.searchParams.set("q", query);
  url.searchParams.set("num", "10");
  const response = await fetch(url, {
    headers: {
      "Accept": "text/html,application/xhtml+xml",
      "Accept-Language": "en-US,en;q=0.9",
      "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    },
    signal: AbortSignal.timeout(6500)
  });
  if (!response.ok || !/text\/html|application\/xhtml/i.test(response.headers.get("content-type") || "")) {
    throw new Error("Google Web HTML returned HTTP " + response.status);
  }
  const results = parseGoogleWebResults(await response.text());
  if (!results.length) throw new Error("Google Web HTML returned no parseable results");
  return results;
}

async function searchHtmlFallbacks(query) {
  const providers = [
    { name: "Google Web (HTML)", run: () => searchGoogleWebHtml(query) },
    { name: "Bing Web", base: "https://www.bing.com/search" },
    { name: "Brave Search", base: "https://search.brave.com/search" },
    { name: "Mojeek", base: "https://www.mojeek.com/search" }
  ];
  const settled = await runProviderPool(providers.map(provider => ({
    name: provider.name,
    run: async () => {
      if (provider.run) return provider.run();
      const url = new URL(provider.base);
      url.searchParams.set("q", query);
      url.searchParams.set("num", "10");
      const response = await fetch(url, {
        headers: {
          "Accept": "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9",
          "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        },
        signal: AbortSignal.timeout(6500)
      });
      if (!response.ok || !/text\/html|application\/xhtml/i.test(response.headers.get("content-type") || "")) {
        throw new Error("HTTP " + response.status);
      }
      const found = parseHtmlSearchResults(await response.text(), provider.base);
      if (!found.length) throw new Error("No parseable results (possibly blocked or challenge page)");
      return found;
    }
  })), SEARCH_PROVIDER_CONCURRENCY);
  const attempts = settled.map((entry, index) => entry.status === "fulfilled"
    ? { name: providers[index].name, results: entry.value }
    : { name: providers[index].name, error: String(entry.reason?.message || entry.reason || "unavailable") });
  const successful = attempts.find(item => item.results?.length);
  return {
    successful,
    failures: attempts.filter(item => !item.results?.length).map(item => item.name + ": " + item.error)
  };
}

function parseGoogleNewsRss(xml) {
  const results = [];
  const itemPattern = new RegExp("<item\\b[^>]*>([\\s\\S]*?)<\\/item>", "gi");
  for (const match of String(xml || "").matchAll(itemPattern)) {
    const item = match[1];
    const read = (tag) => {
      const pattern = new RegExp("<" + tag + "\\b[^>]*>([\\s\\S]*?)<\\/" + tag + ">", "i");
      const value = item.match(pattern)?.[1] || "";
      return decodeHtml(value.replaceAll("<![CDATA[", "").replaceAll("]]>", "").replace(/<[^>]+>/g, " ").trim());
    };
    const title = read("title");
    const rawUrl = read("link");
    const publishedDate = read("pubDate");
    const content = stripHtml(read("description")).slice(0, 1400);
    if (!title || !rawUrl || !Number.isFinite(Date.parse(publishedDate))) continue;
    let url;
    try { url = new URL(rawUrl); } catch { continue; }
    if (url.protocol !== "https:") continue;
    results.push({ title: title.slice(0, 240), url: url.href, content, publishedDate: new Date(publishedDate).toISOString() });
    if (results.length >= 8) break;
  }
  return results;
}
function normalizeNewsDiscoveryQuery(query) {
  const raw = String(query || "");
  const translated = raw
    .replace(/الذكاء\s*الاصطناعي|ذكاء\s*اصطناعي/g, " artificial intelligence ")
    .replace(/التكنولوجيا|تقنية|تقنيات/g, " technology ")
    .replace(/الروبوتات|روبوت/g, " robotics ")
    .replace(/الفضاء/g, " space ");
  const cleaned = translated
    .replace(/\b(?:what|are|the|about|please|tell|me|find|show|give|latest|newest|current|recent|breaking|news|today|yesterday|this week|this month|2026)\b/gi, " ")
    .replace(/ما|هي|هو|عن|من|في|اليوم|أحدث|آخر|اخر|أخبار|اخبار|حديث|حالي|الجديدة|جديد/g, " ")
    .replace(/[?!،,.؛:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.split(" ").filter((term) => term.length > 1).slice(0, 8).join(" ") || raw.slice(0, 160);
}

async function searchGdeltNews(query) {
  const url = new URL("https://api.gdeltproject.org/api/v2/doc/doc");
  url.searchParams.set("query", normalizeNewsDiscoveryQuery(query));
  url.searchParams.set("mode", "ArtList");
  url.searchParams.set("format", "json");
  url.searchParams.set("maxrecords", "10");
  url.searchParams.set("timespan", "7d");
  url.searchParams.set("sort", "HybridRel");
  const response = await fetch(url, {
    headers: { "Accept": "application/json", "User-Agent": "CreatorFlowResearch/1.0" },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("GDELT returned HTTP " + response.status);
  const data = await response.json().catch(() => ({}));
  const results = (Array.isArray(data.articles) ? data.articles : []).slice(0, 12).map((item) => ({
    title: String(item.title || "").slice(0, 240),
    url: String(item.url || ""),
    content: "",
    // seendate is discovery time, NOT publication time; publication is verified from the article page.
    discoveredAt: String(item.seendate || "")
  })).filter((item) => item.title && /^https?:\/\//i.test(item.url));
  if (!results.length) throw new Error("GDELT returned no article candidates.");
  return results;
}

async function searchPublisherRss(query) {
  const normalized = normalizeNewsDiscoveryQuery(query);
  const isAiTopic = /\b(?:artificial intelligence|ai|machine learning|chatgpt|openai|generative ai|technology|tech)\b/i.test(normalized) ||
    /الذكاء\s*الاصطناعي|ذكاء\s*اصطناعي|تقنية|تكنولوجيا/.test(String(query || ""));
  if (!isAiTopic) return [];
  const feeds = [
    { name: "The Verge", url: "https://www.theverge.com/rss/index.xml" },
    { name: "TechCrunch", url: "https://techcrunch.com/feed/" },
    { name: "Ars Technica", url: "https://feeds.arstechnica.com/arstechnica/index" },
    { name: "MIT Technology Review", url: "https://www.technologyreview.com/feed/" }
  ];
  const responses = await runProviderPool(feeds.map(feed => ({
    name: feed.name + " publisher RSS",
    run: async () => {
      const response = await fetch(feed.url, {
        headers: { "Accept": "application/rss+xml,application/atom+xml,application/xml,text/xml", "User-Agent": "Mozilla/5.0 (compatible; CreatorFlowResearch/1.0)" },
        signal: AbortSignal.timeout(7000)
      });
      if (!response.ok) throw new Error(feed.name + " RSS HTTP " + response.status);
      const items = parseGoogleNewsRss(await response.text());
      const relevantItems = items.filter(item => /\b(ai|artificial intelligence|machine learning|deep learning|generative|chatgpt|openai|anthropic|google deepmind|gemini|llm|robotics|technology|tech)\b/i.test(item.title + " " + item.content));
      if (!relevantItems.length) throw new Error(feed.name + " RSS contained no relevant dated items");
      return relevantItems.map(item => ({ ...item, provider: feed.name }));
    }
  })), SEARCH_PROVIDER_CONCURRENCY);
  const results = [];
  const failures = [];
  const seen = new Set();
  const relevant = /\b(ai|artificial intelligence|machine learning|deep learning|generative|chatgpt|openai|anthropic|google deepmind|gemini|llm|robotics|technology|tech)\b/i;
  for (let index = 0; index < responses.length; index += 1) {
    const response = responses[index];
    if (response.status !== "fulfilled") {
      failures.push(feeds[index].name + ": " + String(response.reason?.message || response.reason || "unavailable"));
      continue;
    }
    for (const item of response.value) {
      if (!relevant.test(item.title + " " + item.content) || seen.has(item.url)) continue;
      seen.add(item.url);
      results.push(item);
    }
  }
  const sorted = results.sort((a, b) => Date.parse(b.publishedDate) - Date.parse(a.publishedDate)).slice(0, 10);
  if (!sorted.length) throw new Error(failures.join("; ") || "Publisher RSS feeds returned no relevant AI/technology articles.");
  return sorted;
}

async function searchBingNewsRss(query) {
  const url = new URL("https://www.bing.com/news/search");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "rss");
  url.searchParams.set("setlang", "en-US");
  const response = await fetch(url, {
    headers: { "Accept": "application/rss+xml,application/xml,text/xml", "User-Agent": "Mozilla/5.0 (compatible; CreatorFlowSearch/1.0)" },
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error("Bing News RSS returned HTTP " + response.status + ".");
  const results = parseGoogleNewsRss(await response.text());
  if (!results.length) throw new Error("Bing News RSS returned no dated results.");
  return results;
}

async function searchGoogleNewsRss(query) {
  const url = new URL("https://news.google.com/rss/search");
  url.searchParams.set("q", query);
  url.searchParams.set("hl", "en-US");
  url.searchParams.set("gl", "US");
  url.searchParams.set("ceid", "US:en");
  const response = await fetch(url, {
    headers: { "Accept": "application/rss+xml,application/xml,text/xml", "User-Agent": "Mozilla/5.0 (compatible; CreatorFlowSearch/1.0)" },
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw new Error("Google News RSS returned HTTP " + response.status + ".");
  const results = parseGoogleNewsRss(await response.text());
  if (!results.length) throw new Error("Google News RSS returned no dated results.");
  return results;
}

function internalQuery(query) {
  const stopWords = new Set([
    "the", "and", "for", "with", "from", "that", "this", "what", "when", "where",
    "which", "who", "how", "why", "are", "was", "were", "is", "am", "be", "been",
    "being", "have", "has", "had", "do", "does", "did", "can", "could", "would",
    "should", "will", "please", "tell", "show", "find", "about", "latest", "news",
    "today", "recent", "current", "أحدث", "احدث", "آخر", "اخر", "أخبار", "اخبار",
    "اليوم", "عن", "ما", "ماذا", "كيف", "لماذا", "هل", "هو", "هي", "في", "من",
    "على", "مع", "هذا", "هذه", "كان", "كانت", "ماهي", "ماهو"
  ]);
  const tokens = String(query || "").toLowerCase().match(/[\\p{L}\\p{N}]{2,}/gu) || [];
  return [...new Set(tokens.filter((term) => !stopWords.has(term)))].slice(0, 10);
}
async function searchOwnIndex(db, query) {
  const terms = internalQuery(query);
  if (!terms.length) return [];
  const match = terms.map((term) => `"${term.replace(/"/g, "")}"`).join(" OR ");
  const result = await db.prepare(`
    SELECT d.title, d.url, d.domain, d.published_at AS publishedDate,
      snippet(search_documents_fts, 1, '⟦', '⟧', ' … ', 22) AS content,
      bm25(search_documents_fts, 8.0, 1.0, 0.1) AS score
    FROM search_documents_fts
    JOIN search_documents d ON d.id = search_documents_fts.rowid
    WHERE search_documents_fts MATCH ?
    ORDER BY score
    LIMIT 8
  `).bind(match).all();
  return (result.results || []).map((row) => ({
    title: String(row.title || "").slice(0, 240),
    url: String(row.url || ""),
    content: String(row.content || "").slice(0, 1400),
    publishedDate: String(row.publishedDate || "").slice(0, 80)
  })).filter((item) => /^https:\/\//i.test(item.url));
}

async function storeVerifiedSearchResults(db, items) {
  if (!db || !Array.isArray(items) || !items.length) return 0;
  const rows = items.filter((item) => item?.verificationStatus === "page_fetched_content_extracted" &&
    /^https:\/\//i.test(String(item.url || ""))).slice(0, 5);
  if (!rows.length) return 0;
  const statements = rows.map((item) => {
    let url;
    try { url = new URL(item.url); } catch { return null; }
    const content = String(item.content || "").slice(0, 6000);
    const source = String(item.title || "") + "\n" + content;
    let hash = 2166136261;
    for (let i = 0; i < source.length; i += 1) {
      hash ^= source.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const contentHash = (hash >>> 0).toString(16).padStart(8, "0");
    return db.prepare(`
      INSERT INTO search_documents (url, domain, title, content, published_at, fetched_at, content_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(url) DO UPDATE SET
        domain = excluded.domain,
        title = excluded.title,
        content = excluded.content,
        published_at = excluded.published_at,
        fetched_at = excluded.fetched_at,
        content_hash = excluded.content_hash
    `).bind(url.href, url.hostname.toLowerCase(), String(item.title || "Untitled source").slice(0, 240),
      content, item.publishedDate || null, item.fetchedAt || new Date().toISOString(), contentHash);
  }).filter(Boolean);
  if (!statements.length) return 0;
  await db.batch(statements);
  return statements.length;
}

function searchCacheKey(query) {
  return String(query || "").trim().toLowerCase().split(/\s+/).filter(Boolean).join(" ").slice(0, 400);
}

function isCachedHttpsUrl(value) {
  try { return new URL(String(value || "")).protocol === "https:"; }
  catch { return false; }
}

async function readVerifiedSearchCache(db, query) {
  if (!db) return null;
  const key = searchCacheKey(query);
  if (!key) return null;
  try {
    const row = await db.prepare(
      "SELECT results_json, provider, expires_at FROM search_query_cache WHERE query_key = ? AND expires_at > ? LIMIT 1"
    ).bind(key, new Date().toISOString()).first();
    if (!row?.results_json) return null;
    const results = JSON.parse(row.results_json);
    if (!Array.isArray(results) || !results.length ||
        results.some(item => item?.verificationStatus !== "page_fetched_content_extracted" || !isCachedHttpsUrl(item.url))) return null;
    return { results, provider: String(row.provider || "Verified search cache") };
  } catch {
    return null;
  }
}

async function writeVerifiedSearchCache(db, query, provider, results) {
  if (!db || !Array.isArray(results) || !results.length) return false;
  const verified = results.filter(item => item?.verificationStatus === "page_fetched_content_extracted" &&
    isCachedHttpsUrl(item.url)).slice(0, 5);
  if (!verified.length) return false;
  const now = new Date();
  const expires = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
  const key = searchCacheKey(query);
  await db.batch([
    db.prepare("INSERT INTO search_query_cache (query_key, results_json, provider, created_at, expires_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(query_key) DO UPDATE SET results_json = excluded.results_json, provider = excluded.provider, created_at = excluded.created_at, expires_at = excluded.expires_at").bind(key, JSON.stringify(verified).slice(0, 30000), String(provider || "Live search").slice(0, 100), now.toISOString(), expires),
    db.prepare("DELETE FROM search_query_cache WHERE expires_at <= ?").bind(now.toISOString()),
    db.prepare("DELETE FROM search_query_cache WHERE query_key IN (SELECT query_key FROM search_query_cache ORDER BY created_at DESC LIMIT -1 OFFSET 5000)")
  ]);
  return true;
}

// Short edge cache for verified non-news results only. Live-news queries bypass it.
const EDGE_SEARCH_CACHE_TTL_SECONDS = 180;
async function edgeSearchCacheKey(query, requestUrl) {
  const normalized = searchCacheKey(query);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('creatorflow-search-v1:' + normalized));
  const hash = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
  const origin = new URL(requestUrl).origin;
  return new Request(origin + '/__search-cache/' + hash, { method: 'GET' });
}
async function readEdgeSearchCache(query, requestUrl) {
  try {
    if (!globalThis.caches || !caches.default) return null;
    const response = await caches.default.match(await edgeSearchCacheKey(query, requestUrl));
    if (!response) return null;
    const payload = await response.json();
    if (!Array.isArray(payload?.results) || !payload.results.length || payload.results.some(item => item?.verificationStatus !== 'page_fetched_content_extracted' || !isCachedHttpsUrl(item.url))) return null;
    return payload;
  } catch { return null; }
}
async function writeEdgeSearchCache(query, payload, requestUrl) {
  try {
    if (!globalThis.caches || !caches.default || !Array.isArray(payload?.results) || !payload.results.length) return false;
    const response = new Response(JSON.stringify(payload), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=' + EDGE_SEARCH_CACHE_TTL_SECONDS + ', s-maxage=' + EDGE_SEARCH_CACHE_TTL_SECONDS } });
    await caches.default.put(await edgeSearchCacheKey(query, requestUrl), response);
    return true;
  } catch { return false; }
}
function metaValue(html, key) {
  const wanted = key.toLowerCase();
  const tags = String(html || "").match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const name = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1];
    const content = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1];
    if (name && content !== undefined && name.toLowerCase() === wanted) return decodeHtml(content);
  }
  return "";
}
function articleDate(html) {
  const candidates = [
    metaValue(html, "article:published_time"), metaValue(html, "datePublished"),
    metaValue(html, "pubdate"), metaValue(html, "publishdate"),
    metaValue(html, "date"), metaValue(html, "DC.date.issued")
  ];
  const jsonDates = [...html.matchAll(/"datePublished"\s*:\s*"([^"]+)"/gi)].map(m => m[1]);
  for (const raw of [...candidates, ...jsonDates]) {
    const time = Date.parse(raw);
    if (Number.isFinite(time)) return new Date(time).toISOString();
  }
  return "";
}
function articleText(html) {
  const main = String(html || "")
    .replace(/<(script|style|noscript|svg|nav|footer|header|form)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .match(/<(?:article|main)[^>]*>([\s\S]*?)<\/(?:article|main)>/i);
  const source = main?.[1] || html;
  return stripHtml(source).slice(0, 6000);
}
function isCurrentNewsQuery(query) {
  return /\b(latest|today|current|recent|breaking|news|this week|yesterday|2026)\b|آخر|اليوم|حالي|حديث|أحدث|اخبار|أخبار|هذا الأسبوع|الأسبوع الحالي/i.test(query);
}
function safeResearchUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  // Reject IP literals and non-public hostnames before making outbound requests.
  if (!hostname || hostname.includes(":") || /^(?:\d{1,3}\.){3}\d{1,3}$/.test(hostname) ||
      hostname === "localhost" || hostname.endsWith(".localhost") ||
      hostname.endsWith(".local") || hostname.endsWith(".internal") ||
      hostname.endsWith(".test") || hostname.endsWith(".invalid") ||
      hostname === "metadata.google.internal") return null;
  return url;
}

function recordVerificationDiagnostic(diagnostics, key) {
  if (!diagnostics) return;
  diagnostics[key] = (diagnostics[key] || 0) + 1;
}

async function fetchVerifiedResearchPage(rawUrl, diagnostics = null) {
  let url = safeResearchUrl(rawUrl);
  if (!url) { recordVerificationDiagnostic(diagnostics, "unsafe_url"); return null; }
  for (let redirects = 0; redirects <= 4; redirects += 1) {
    const response = await fetch(url.href, {
      redirect: "manual",
      headers: { "Accept": "text/html,application/xhtml+xml", "User-Agent": "Mozilla/5.0 (compatible; CreatorFlowResearch/1.0)" },
      signal: AbortSignal.timeout(9000)
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location || redirects === 4) { recordVerificationDiagnostic(diagnostics, "redirect_rejected"); return null; }
      let next;
      try { next = new URL(location, url); } catch { recordVerificationDiagnostic(diagnostics, "invalid_redirect"); return null; }
      url = safeResearchUrl(next.href);
      if (!url) { recordVerificationDiagnostic(diagnostics, "unsafe_redirect"); return null; }
      continue;
    }
    if (!response.ok) { recordVerificationDiagnostic(diagnostics, "publisher_http_error"); return null; }
    if (!/text\/html|application\/xhtml/i.test(response.headers.get("content-type") || "")) { recordVerificationDiagnostic(diagnostics, "non_html_response"); return null; }
    const finalUrl = safeResearchUrl(response.url || url.href);
    if (!finalUrl) { recordVerificationDiagnostic(diagnostics, "unsafe_final_url"); return null; }
    recordVerificationDiagnostic(diagnostics, "publisher_pages_fetched");
    return { response, finalUrl };
  }
  recordVerificationDiagnostic(diagnostics, "redirect_limit");
  return null;
}

async function verifySearchResults(items, query, diagnostics = null) {
  const currentNews = isCurrentNewsQuery(query);
  const now = Date.now();
  const checked = await Promise.all((items || []).slice(0, 8).map(async (item) => {
    try {
      const fetched = await fetchVerifiedResearchPage(item.url, diagnostics);
      if (!fetched) return null;
      const { response, finalUrl } = fetched;
      const html = (await response.text()).slice(0, 1200000);
      const pageContent = articleText(html);
      // Publisher pages may be script-rendered; supplement short extracted text
      // with the dated search-provider snippet, while still fetching the source URL.
      const providerSnippet = stripHtml(item.content || "");
      const content = pageContent.length >= 160 ? pageContent : [pageContent, providerSnippet].filter(Boolean).join(" ");
      // Some publishers render most article text client-side. A successfully fetched HTML page plus a meaningful provider snippet and a valid publication date is still useful evidence; reject only near-empty material.\n      if (content.length < 60) { recordVerificationDiagnostic(diagnostics, "content_too_short"); return null; }
      // Current-news freshness is proven by the publisher page itself, never by
      // a search feed's pubDate or a discovery timestamp.
      const pagePublishedDate = articleDate(html);
      const publishedDate = currentNews ? pagePublishedDate : (pagePublishedDate || String(item.publishedDate || ""));
      const publishedTime = Date.parse(publishedDate);
      if (currentNews && !Number.isFinite(publishedTime)) { recordVerificationDiagnostic(diagnostics, "publication_date_missing"); return null; }
      if (currentNews && publishedTime > now + 86400000) { recordVerificationDiagnostic(diagnostics, "publication_date_in_future"); return null; }
      if (currentNews && now - publishedTime > 30 * 86400000) { recordVerificationDiagnostic(diagnostics, "publication_date_too_old"); return null; }
      const title = metaValue(html, "og:title") || (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || item.title);
      recordVerificationDiagnostic(diagnostics, "verified_sources");
      return {
        title: stripHtml(title).slice(0, 240),
        url: finalUrl.href,
        content: content.slice(0, 2600),
        publishedDate: Number.isFinite(publishedTime) ? new Date(publishedTime).toISOString() : "",
        fetchedAt: new Date(now).toISOString(),
        verificationStatus: "page_fetched_content_extracted"
      };
    } catch {
      recordVerificationDiagnostic(diagnostics, "publisher_fetch_timeout_or_error");
      return null;
    }
  }));
  return checked.filter(Boolean);
}

async function runResearchPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  if (!allowedOrigin(origin)) return reply({ error: "Origin not allowed." }, 403, origin);
  const auth = await googleUser(request);
  if (auth.error) return reply({ error: auth.error }, auth.status, origin);
  let body;
  try { body = await request.json(); } catch { return reply({ error: "Invalid JSON request." }, 400, origin); }
  const query = typeof body?.query === "string" ? body.query.trim() : "";
  if (query.length < 3 || query.length > 400) return reply({ error: "Search query must contain 3 to 400 characters." }, 400, origin);

  // Never use cached/internal index entries as proof of live or current facts.
  // Search providers only discover candidate URLs; every candidate is fetched and checked.
  const providerFailures = [];
  let candidates = [];
  let provider = "";

  const currentNews = isCurrentNewsQuery(query);

  // Only previously publisher-verified non-news results may be served from edge cache.
  if (!currentNews) {
    const edgeCached = await readEdgeSearchCache(query, request.url);
    if (edgeCached) return reply({ ...edgeCached, provider: 'CreatorFlow edge cache', cached: true, cacheTtlSeconds: EDGE_SEARCH_CACHE_TTL_SECONDS }, 200, origin);
  }

  // Reuse only recently verified non-news results. Current-news queries always
  // go to live discovery and are never answered from this cache.
  if (!currentNews && env.SEARCH_DB) {
    const cached = await readVerifiedSearchCache(env.SEARCH_DB, query);
    if (cached) return reply({
      provider: "CreatorFlow verified cache",
      sourceProvider: cached.provider,
      results: cached.results,
      checkedAt: new Date().toISOString(),
      cached: true,
      cacheTtlSeconds: 900
    }, 200, origin);
  }

  // Fast path for current news: the old sequential fallback chain spent too
  // long probing blocked engines before reaching GDELT/RSS, so the request timed out.
  if (currentNews) {
    const verificationDiagnostics = {};
    const configuredSearx = [
      ...(typeof env.SEARXNG_BASE_URLS === "string" ? env.SEARXNG_BASE_URLS.split(",").flatMap(value => value.split(String.fromCharCode(10))) : []),
      ...(typeof env.SEARXNG_BASE_URL === "string" ? [env.SEARXNG_BASE_URL] : [])
    ].map(value => { let base = value.trim(); while (base.endsWith("/")) base = base.slice(0, -1); return base; }).filter(Boolean);
    // The previous current-news fast path bypassed configured APIs completely.
    const discoveryTasks = [
      { name: "Google Web HTML", run: () => searchGoogleWebHtml(query) },
      { name: "Google News RSS", run: () => searchGoogleNewsRss(query) },
      { name: "Bing News RSS", run: () => searchBingNewsRss(query) },
      { name: "GDELT News API", run: () => searchGdeltNews(query) }
    ];
    if (env.TAVILY_API_KEY) discoveryTasks.push({ name: "Tavily API", run: async () => {
      const response = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Authorization": `Bearer ${env.TAVILY_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ query, topic: "news", time_range: "month", search_depth: "advanced", max_results: 8, include_answer: false }),
        signal: AbortSignal.timeout(12000)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error("Tavily returned HTTP " + response.status);
      const found = normalizeTavilyResults(data.results);
      if (!found.length) throw new Error("Tavily returned no candidates");
      return found;
    }});
    const googleKey = env.GOOGLE_SEARCH_API_KEY || env.GOOGLE_CSE_API_KEY;
    const googleEngine = env.GOOGLE_SEARCH_ENGINE_ID || env.GOOGLE_CSE_ID;
    if (googleKey && googleEngine) discoveryTasks.push({ name: "Google Programmable Search", run: async () => {
      const url = new URL("https://www.googleapis.com/customsearch/v1");
      url.searchParams.set("key", googleKey); url.searchParams.set("cx", googleEngine);
      url.searchParams.set("q", query); url.searchParams.set("num", "8");
      const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error("Google Search returned HTTP " + response.status);
      const found = normalizeGoogleResults(data.items);
      if (!found.length) throw new Error("Google Search returned no candidates");
      return found;
    }});
    if (!configuredSearx.length) discoveryTasks.push({ name: "Public SearXNG rotation", run: async () => {
      const instances = await getPublicSearxInstances(2);
      const attempts = await runProviderPool(instances.map(base => ({
        name: "Public SearXNG " + new URL(base).hostname,
        run: async () => {
          const url = new URL(base + "/search");
          url.searchParams.set("q", query); url.searchParams.set("format", "json");
          const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(6000) });
          if (!response.ok || !(response.headers.get("content-type") || "").includes("json")) throw new Error("HTTP " + response.status);
          const found = normalizeSearxResults((await response.json()).results);
          if (!found.length) throw new Error("No usable JSON results");
          return found;
        }
      })), 2);
      const found = attempts.flatMap(entry => entry.status === "fulfilled" ? entry.value : []);
      if (!found.length) throw new Error("No healthy public SearXNG instance returned results");
      return found;
    }});
    if (configuredSearx.length) discoveryTasks.push({ name: "Configured SearXNG", run: async () => {
      const attempts = await runProviderPool(configuredSearx.slice(0, 2).map(base => ({
        name: "Configured SearXNG " + new URL(base).hostname,
        run: async () => {
          const url = new URL(base + "/search");
          url.searchParams.set("q", query); url.searchParams.set("format", "json");
          const response = await fetch(url, { headers: { "Accept": "application/json" }, signal: AbortSignal.timeout(7000) });
          if (!response.ok) throw new Error("HTTP " + response.status);
          const data = await response.json();
          const found = normalizeSearxResults(data.results);
          if (!found.length) throw new Error("No usable candidates");
          return found;
        }
      })), 2);
      const found = attempts.flatMap(entry => entry.status === "fulfilled" ? entry.value : []);
      if (!found.length) throw new Error("Configured SearXNG returned no candidates");
      return found;
    }});
    const discovery = await runProviderPool(discoveryTasks, SEARCH_PROVIDER_CONCURRENCY);
    const names = discoveryTasks.map(task => task.name);
    const candidates = [];
    const providerFailures = [];
    const seen = new Set();
    discovery.forEach((entry, index) => {
      if (entry.status !== "fulfilled") {
        providerFailures.push(names[index] + ": " + String(entry.reason?.message || entry.reason || "unavailable"));
        return;
      }
      for (const item of entry.value || []) {
        let normalized;
        try { normalized = new URL(item.url).href; } catch { continue; }
        if (seen.has(normalized)) continue;
        seen.add(normalized);
        candidates.push({ ...item, url: normalized });
      }
    });
    let results = await verifySearchResults(candidates.slice(0, 6), query, verificationDiagnostics);
    if (!results.length) {
      try {
        const ddg = await searchDuckDuckGo(query);
        const extra = ddg.filter(item => !seen.has(item.url)).slice(0, 4);
        results = await verifySearchResults(extra, query, verificationDiagnostics);
        if (results.length) candidates.push(...extra);
      } catch (error) {
        providerFailures.push("DuckDuckGo fallback: " + String(error?.message || error));
      }
    }
    if (!results.length) {
      try {
        const htmlFallback = await searchHtmlFallbacks(query);
        if (htmlFallback.successful?.results?.length) {
          const extra = htmlFallback.successful.results.filter(item => !seen.has(item.url)).slice(0, 5);
          const htmlResults = await verifySearchResults(extra, query, verificationDiagnostics);
          if (htmlResults.length) {
            candidates.push(...extra);
            results = htmlResults;
            providerFailures.push("Aggregator outage: " + htmlFallback.successful.name + " HTML fallback succeeded.");
          }
        }
        providerFailures.push(...htmlFallback.failures.slice(0, 3));
      } catch (error) {
        providerFailures.push("HTML search fallback: " + String(error?.message || error));
      }
    }
    // Independent publisher feeds keep discovery available when shared
    // aggregators return 429/503. Their dates are not trusted; publisher
    // pages still must pass normal content + publication-date verification.
    if (!results.length) {
      try {
        const publisherCandidates = await searchPublisherRss(query);
        if (publisherCandidates.length) {
          const publisherResults = await verifySearchResults(publisherCandidates, query, verificationDiagnostics);
          if (publisherResults.length) {
            candidates.push(...publisherCandidates);
            results = publisherResults;
            providerFailures.push("Aggregator outage: publisher RSS fallback succeeded.");
          } else {
            providerFailures.push("Publisher RSS returned candidates, but publisher pages failed content/date verification.");
          }
        } else {
          providerFailures.push("Publisher RSS fallback returned no relevant AI/technology candidates.");
        }
      } catch (error) {
        providerFailures.push("Publisher RSS fallback: " + String(error?.message || error));
      }
    }
    if (results.length) {
      // Keep a small, verified-only local index warm. Current-news requests
      // still always use live discovery and never trust this index as proof.
      if (env.SEARCH_DB) {
        try { await storeVerifiedSearchResults(env.SEARCH_DB, results); }
        catch { providerFailures.push("Verified results could not be added to the internal index."); }
      }
      return reply({
        provider: "Live search providers + publisher verification",
        results, checkedAt: new Date().toISOString(),
        freshnessPolicy: "News queries: dated publisher pages from the last 30 days only.",
        rejectedCandidates: Math.max(0, candidates.length - results.length)
      }, 200, origin);
    }
    return reply({
      error: "No source pages passed content and date verification. No unverified results are being presented.",
      code: "NO_VERIFIED_SOURCES", provider: "live-news discovery",
      provider_failures: providerFailures, verification_diagnostics: verificationDiagnostics,
      attempted_sources: names.concat(["DuckDuckGo fallback", "Publisher RSS fallback"]), checkedAt: new Date().toISOString()
    }, 502, origin);
  }

  // A local documentation index is not a live news provider. Do not let
  // stale indexed documents suppress live search for current-news requests.
  if (!currentNews && env.SEARCH_DB) {
    try {
      candidates = await searchOwnIndex(env.SEARCH_DB, query);
      if (candidates.length) provider = "CreatorFlow D1 index";
    } catch {
      providerFailures.push("CreatorFlow's internal search index could not be queried.");
    }
  }

  if (!candidates.length && env.TAVILY_API_KEY) {
    try {
      const response = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Authorization": `Bearer ${env.TAVILY_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ query, search_depth: "advanced", max_results: 8, include_answer: false }),
        signal: AbortSignal.timeout(12000)
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok) { candidates = normalizeTavilyResults(data.results); provider = "Tavily"; }
      else providerFailures.push("Tavily search failed.");
    } catch { providerFailures.push("Tavily could not be reached."); }
  }

  const googleKey = env.GOOGLE_SEARCH_API_KEY || env.GOOGLE_CSE_API_KEY;
  const googleEngine = env.GOOGLE_SEARCH_ENGINE_ID || env.GOOGLE_CSE_ID;
  if (!candidates.length && googleKey && googleEngine) {
    try {
      const url = new URL("https://www.googleapis.com/customsearch/v1");
      url.searchParams.set("key", googleKey); url.searchParams.set("cx", googleEngine);
      url.searchParams.set("q", query); url.searchParams.set("num", "8");
      const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
      const data = await response.json().catch(() => ({}));
      if (response.ok) { candidates = normalizeGoogleResults(data.items); provider = "Google Programmable Search"; }
      else providerFailures.push("Google Search failed.");
    } catch { providerFailures.push("Google Search could not be reached."); }
  }

  if (!candidates.length && !currentNews) {
    try {
      candidates = await searchGoogleWebHtml(query);
      provider = "Google Web (HTML)";
    } catch {
      providerFailures.push("Google Web HTML search was blocked or returned no usable results.");
    }
  }
  // Use configured SearXNG endpoints first, then discover healthy public
  // instances from the community-maintained searx.space registry.
  // Queries sent to public instances are visible to their independent operators.
  if (!candidates.length) {
    const configuredSearx = [
      ...(typeof env.SEARXNG_BASE_URLS === "string" ? env.SEARXNG_BASE_URLS.split(",").flatMap(value => value.split(String.fromCharCode(10))) : []),
      ...(typeof env.SEARXNG_BASE_URL === "string" ? [env.SEARXNG_BASE_URL] : [])
    ].map(value => value.trim().replace(new RegExp("/+$"), "")).filter(Boolean);

    let publicSearx = [];
    if (!configuredSearx.length) {
      try { publicSearx = await getPublicSearxInstances(2); }
      catch { providerFailures.push("The public SearXNG instance registry could not be reached."); }
    }

    const searxInstances = [...new Set([...configuredSearx.slice(0, 2), ...publicSearx])].slice(0, 2);
    const attempts = await runProviderPool(searxInstances.map(base => ({
      name: (configuredSearx.includes(base) ? "Configured SearXNG " : "Public SearXNG ") + new URL(base).hostname,
      run: async () => {
        const url = new URL(base + "/search");
        if (url.protocol !== "https:") return null;
        url.searchParams.set("format", "json");
        url.searchParams.set("q", query);
        const response = await fetch(url, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(5000)
        });
        if (response.ok) {
          const contentType = response.headers.get("content-type") || "";
          if (contentType.includes("json")) {
            const data = await response.json().catch(() => ({}));
            const found = normalizeSearxResults(data.results);
            if (found.length) return { base, results: found };
          }
        }
        // Retry the same instance using ordinary HTML; many public instances disable JSON.
        const htmlUrl = new URL(base + "/search");
        htmlUrl.searchParams.set("q", query);
        const htmlResponse = await fetch(htmlUrl, {
          headers: { Accept: "text/html,application/xhtml+xml", "User-Agent": "Mozilla/5.0 (compatible; CreatorFlowSearch/1.0)" },
          signal: AbortSignal.timeout(5000)
        });
        if (!htmlResponse.ok || !/text\/html|application\/xhtml/i.test(htmlResponse.headers.get("content-type") || "")) return null;
        const found = parseSearxHtml(await htmlResponse.text());
        if (!found.length) throw new Error("No usable HTML results");
        return { base, results: found };
      }
    })), 2);
    const successfulEntry = attempts.find(entry => entry.status === "fulfilled");
    const successful = successfulEntry?.value || null;
    if (successful) {
      candidates = successful.results;
      provider = configuredSearx.includes(successful.base)
        ? "Configured SearXNG"
        : "Public SearXNG";
    } else if (searxInstances.length) {
      providerFailures.push("No configured or public SearXNG instance returned usable JSON results.");
    }
  }

  if (!candidates.length) {
    try { candidates = await searchDuckDuckGo(query); provider = "DuckDuckGo"; }
    catch { providerFailures.push("DuckDuckGo could not return usable results."); }
  }


  if (!candidates.length) {
    const htmlSearch = await searchHtmlFallbacks(query);
    providerFailures.push(...htmlSearch.failures);
    if (htmlSearch.successful) {
      candidates = htmlSearch.successful.results;
      provider = htmlSearch.successful.name;
    }
  }

  const verificationDiagnostics = {};
  let results = await verifySearchResults(candidates, query, verificationDiagnostics);
  // If the first provider's links cannot be opened or verified, try independent live sources.
  if (!results.length && provider !== "DuckDuckGo") {
    try {
      const fallbackCandidates = await searchDuckDuckGo(query);
      const fallbackResults = await verifySearchResults(fallbackCandidates, query, verificationDiagnostics);
      if (fallbackResults.length) {
        candidates = fallbackCandidates;
        results = fallbackResults;
        provider = "DuckDuckGo";
      }
    } catch { providerFailures.push("DuckDuckGo fallback could not return verifiable pages."); }
  }
  // If DuckDuckGo produced candidate links but every page failed verification,
  // do not stop there: try independent HTML search providers as a second-stage fallback.
  if (!results.length) {
    const htmlSearch = await searchHtmlFallbacks(query);
    providerFailures.push(...htmlSearch.failures);
    if (htmlSearch.successful) {
      const htmlResults = await verifySearchResults(htmlSearch.successful.results, query, verificationDiagnostics);
      if (htmlResults.length) {
        candidates = htmlSearch.successful.results;
        results = htmlResults;
        provider = htmlSearch.successful.name;
      } else {
        providerFailures.push(htmlSearch.successful.name + " returned candidate pages, but none passed content/date verification.");
      }
    }
  }

  // GDELT is an independent, free news discovery source. Its seen-date is diagnostic only;
  // the publisher page must still provide a verifiable publication date for current-news queries.
  if (!results.length && currentNews) {
    try {
      const gdeltCandidates = await searchGdeltNews(query);
      const gdeltResults = await verifySearchResults(gdeltCandidates, query, verificationDiagnostics);
      if (gdeltResults.length) {
        candidates = gdeltCandidates;
        results = gdeltResults;
        provider = "GDELT + publisher verification";
      } else {
        providerFailures.push("GDELT found " + gdeltCandidates.length + " articles, but publisher pages did not pass content/date verification.");
      }
    } catch (error) {
      providerFailures.push("GDELT: " + String(error?.message || error));
    }
  }
  // Google News RSS supplies dated article links when ordinary web-search HTML is blocked.
  if (!results.length) {
    try {
      const rssCandidates = await searchGoogleNewsRss(query);
      const rssResults = await verifySearchResults(rssCandidates, query, verificationDiagnostics);
      if (rssResults.length) {
        candidates = rssCandidates;
        results = rssResults;
        provider = "Google News RSS";
      } else {
        providerFailures.push("Google News RSS returned links, but none passed article verification.");
      }
    } catch { providerFailures.push("Google News RSS could not return usable dated results."); }
  }
  if (!results.length) {
    try {
      const bingCandidates = await searchBingNewsRss(query);
      const bingResults = await verifySearchResults(bingCandidates, query, verificationDiagnostics);
      if (bingResults.length) {
        candidates = bingCandidates;
        results = bingResults;
        provider = "Bing News RSS";
      } else {
        providerFailures.push("Bing News RSS returned links, but none passed article verification.");
      }
    } catch { providerFailures.push("Bing News RSS could not return usable dated results."); }
  }
  if (results.length) {
    // Only publisher pages that passed content and date checks enter the
    // internal full-text index; external candidates are never indexed raw.
    if (env.SEARCH_DB) {
      try {
        await storeVerifiedSearchResults(env.SEARCH_DB, results);
        if (!currentNews) await writeVerifiedSearchCache(env.SEARCH_DB, query, provider, results);
      } catch { providerFailures.push("Verified results could not be stored in the internal search layer."); }
    }
    const responsePayload = {
      provider,
      results,
      checkedAt: new Date().toISOString(),
      freshnessPolicy: isCurrentNewsQuery(query) ? "News queries: dated pages from the last 30 days only." : "Page content fetched; publication dates shown when available.",
      rejectedCandidates: Math.max(0, candidates.length - results.length)
    };
    if (!currentNews) await writeEdgeSearchCache(query, responsePayload, request.url);
    return reply(responsePayload, 200, origin);
  }
  return reply({
    error: "No source pages passed content and date verification. No unverified results are being presented.",
    code: "NO_VERIFIED_SOURCES",
    provider: provider || "none",
    provider_failures: providerFailures.slice(0, 12),
    verification_diagnostics: verificationDiagnostics,
    attempted_sources: ["Tavily (if configured)", "Google Programmable Search (if configured)", "SearXNG", "DuckDuckGo", "Google Web HTML (best-effort; may be blocked)", "Bing Web", "Brave Search", "Mojeek", "GDELT News API (7-day window)", "Google News RSS", "Bing News RSS"],
    checkedAt: new Date().toISOString()
  }, 502, origin);
}

// Coalesce duplicate in-flight requests for one authenticated session within an isolate.
// This is an optimization, not a global lock or a guarantee of 100k unique searches.
const inFlightResearch = new Map();
export async function onRequestPost(context) {
  activeSharedSearchGateway = context.env?.SEARCH_GATEWAY || null;
  let body;
  try { body = await context.request.clone().json(); } catch { return runResearchPost(context); }
  const query = typeof body?.query === 'string' ? body.query.trim().replace(/\s+/g, ' ').toLowerCase() : '';
  const authorization = context.request.headers.get('Authorization') || '';
  if (query.length < 3 || query.length > 400 || !authorization.startsWith('Bearer ')) return runResearchPost(context);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(authorization));
  const tokenKey = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
  const key = tokenKey + ':' + query;
  const existing = inFlightResearch.get(key);
  if (existing) {
    const shared = await existing;
    const data = await shared.clone().json().catch(() => null);
    return data ? reply(data, shared.status, context.request.headers.get('Origin') || '') : shared;
  }
  const pending = runResearchPost(context);
  inFlightResearch.set(key, pending);
  try {
    const response = await pending;
    const data = await response.clone().json().catch(() => null);
    return data ? reply(data, response.status, context.request.headers.get('Origin') || '') : response;
  } finally { inFlightResearch.delete(key); }
}