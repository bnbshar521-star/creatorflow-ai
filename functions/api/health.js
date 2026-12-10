const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";
const DEFAULT_CLOUDFLARE_ACCOUNT_ID = "59a5a1c21b4e3f8cc9dfffa593607d81";
const allowedOrigin = (origin) => !origin || origin === ALLOWED_ORIGIN ||
  /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);

function response(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": allowedOrigin(origin) ? (origin || ALLOWED_ORIGIN) : ALLOWED_ORIGIN,
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin"
    }
  });
}

export async function onRequestOptions({ request }) {
  const origin = request.headers.get("Origin") || "";
  return new Response(null, { status: 204, headers: {
    "Access-Control-Allow-Origin": allowedOrigin(origin) ? (origin || ALLOWED_ORIGIN) : ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  }});
}


async function checkGithubRepository(token, repository) {
  if (!token || !repository || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    return { configured: !!token, accessible: false, can_push: false, reason: "missing_configuration" };
  }
  try {
    const result = await fetch(`https://api.github.com/repos/${repository}`, {
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "CreatorFlow-AI" },
      signal: AbortSignal.timeout(8000)
    });
    const raw = await result.text().catch(() => "");
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch {}
    if (!result.ok) return {
      configured: true, accessible: false, can_push: false, http_status: result.status,
      github_message: typeof data?.message === "string" ? data.message.slice(0, 240) : (raw ? raw.slice(0, 160) : null),
      response_body_present: !!raw,
      response_content_type: result.headers.get("content-type"),
      github_request_id: result.headers.get("x-github-request-id"),
      rate_limit_remaining: result.headers.get("x-ratelimit-remaining"),
      rate_limit_reset: result.headers.get("x-ratelimit-reset"),
      retry_after: result.headers.get("retry-after"),
      reason: result.status === 404 ? "repository_not_found_or_token_cannot_access_it" :
        result.status === 403 ? "github_rejected_token_or_rate_limited" : "github_repository_check_failed"
    };
    return {
      configured: true, accessible: true, can_push: data?.permissions?.push === true,
      http_status: result.status,
      reason: data?.permissions?.push === true ? "ok" :
        data?.permissions?.push === false ? "token_lacks_repository_write_access" : "write_permission_not_confirmed"
    };
  } catch {
    return { configured: !!token, accessible: false, can_push: false, reason: "github_check_unreachable" };
  }
}

export async function onRequestGet({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  if (!allowedOrigin(origin)) return response({ error: "Origin not allowed." }, 403, origin);

  let searchIndexReadable = false;
  let searchIndexDocuments = null;
  if (env.SEARCH_DB) {
    try {
      const row = await env.SEARCH_DB.prepare(
        "SELECT COUNT(*) AS documents FROM search_documents"
      ).first();
      searchIndexDocuments = Number(row?.documents) || 0;
      searchIndexReadable = true;
    } catch {
      // Report an unavailable or uninitialized index without exposing database details.
    }
  }

  let searchSourceMetrics = null;
  let latestIngestion = null;
  if (env.SEARCH_DB) {
    try {
      searchSourceMetrics = await env.SEARCH_DB.prepare(
        "SELECT COUNT(*) AS total, SUM(CASE WHEN enabled=1 THEN 1 ELSE 0 END) AS enabled FROM search_sources"
      ).first();
      latestIngestion = await env.SEARCH_DB.prepare(
        "SELECT scheduled_at, sources_checked, documents_indexed, created_at FROM search_ingestion_runs ORDER BY id DESC LIMIT 1"
      ).first();
    } catch {
      // Older databases may not yet have the scheduled-ingestion tables.
    }
  }

  let sharedGatewayHealth = null;
  if (env.SEARCH_GATEWAY) {
    try {
      const gatewayResponse = await env.SEARCH_GATEWAY.fetch("https://search-gateway.internal/health");
      sharedGatewayHealth = await gatewayResponse.json().catch(() => null);
      if (!gatewayResponse.ok) sharedGatewayHealth = { status: "degraded" };
    } catch {
      sharedGatewayHealth = { status: "unreachable" };
    }
  }

  const githubTokenNew = env.GITHUB_TOKEN_NEW || "";
  const githubTokenLegacy = env.GITHUB_TOKEN || "";
  const [githubNew, githubLegacy] = await Promise.all([
    checkGithubRepository(githubTokenNew, env.PROJECTS_GITHUB_REPOSITORY),
    checkGithubRepository(githubTokenLegacy, env.PROJECTS_GITHUB_REPOSITORY)
  ]);
  const githubToken = githubTokenNew || githubTokenLegacy;
  const github = githubTokenNew ? githubNew : githubLegacy;
  const checks = {
    // Ollama is a valid self-hosted inference provider in open-source mode too.
    // Strict OSS mode must not count the managed AI binding as a usable model.
    ai: env.OSS_ONLY === "true" ? !!env.OLLAMA_BASE_URL : !!env.AI || !!env.OLLAMA_BASE_URL,
    search_database: !!env.SEARCH_DB,
    search_index_readable: searchIndexReadable,
    search_index_populated: searchIndexReadable && searchIndexDocuments > 0,
    builder_tasks: !!env.BUILD_TASKS,
    website_builder: !!env.WEBSITE_BUILDER,
    app_builder: !!env.APP_BUILDER,
    supabase_service_role_secret: typeof env.SUPABASE_SERVICE_ROLE_KEY === "string" && env.SUPABASE_SERVICE_ROLE_KEY.length > 20,
    github_token_secret: typeof githubToken === "string" && githubToken.length > 20,
    dedicated_projects_repository: typeof env.PROJECTS_GITHUB_REPOSITORY === "string" && env.PROJECTS_GITHUB_REPOSITORY.includes("/") && env.PROJECTS_GITHUB_REPOSITORY !== "bnbshar521-star/creatorflow-ai",
    github_repository_access: github.accessible,
    github_repository_write_access: github.can_push,
    cloudflare_pages_token_secret: typeof env.CLOUDFLARE_API_TOKEN === "string" && env.CLOUDFLARE_API_TOKEN.length > 20,
    cloudflare_account_id: /^[a-f0-9]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID || DEFAULT_CLOUDFLARE_ACCOUNT_ID)),
    independent_pages_deployment: typeof env.CLOUDFLARE_API_TOKEN === "string" && env.CLOUDFLARE_API_TOKEN.length > 20 && /^[a-f0-9]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID || DEFAULT_CLOUDFLARE_ACCOUNT_ID))

  };
  const missing = Object.entries(checks).filter(([, ready]) => !ready).map(([name]) => name);
  const optionalDeploymentChecks = ["cloudflare_pages_token_secret", "independent_pages_deployment"];
  const requiredMissing = missing.filter((name) => !name.startsWith("search_index_") && !optionalDeploymentChecks.includes(name));
  const status = requiredMissing.length ? "needs_configuration" :
    (!checks.search_index_readable || !checks.search_index_populated || !checks.independent_pages_deployment ? "degraded" : "ready");
  return response({
    service: "CreatorFlow AI",
    status,
    checks,
    github_repository: {
      reason: github.reason,
      http_status: github.http_status || null,
      github_message: github.github_message || null,
      rate_limit_remaining: github.rate_limit_remaining || null,
      rate_limit_reset: github.rate_limit_reset || null,
      retry_after: github.retry_after || null,
      response_body_present: github.response_body_present ?? null,
      response_content_type: github.response_content_type || null,
      github_request_id: github.github_request_id || null
    },
    github_token_tests: {
      GITHUB_TOKEN_NEW: {
        configured: githubNew.configured,
        accessible: githubNew.accessible,
        can_push: githubNew.can_push,
        http_status: githubNew.http_status || null,
        reason: githubNew.reason
      },
      GITHUB_TOKEN: {
        configured: githubLegacy.configured,
        accessible: githubLegacy.accessible,
        can_push: githubLegacy.can_push,
        http_status: githubLegacy.http_status || null,
        reason: githubLegacy.reason
      }
    },
    search_gateway: {
      mode: env.SEARCH_GATEWAY ? "shared_sharded_durable_objects" : "bounded_per_isolate",
      max_concurrent_providers_per_isolate: 2,
      circuit_breaker: true,
      circuit_cooldown_ms: 30000,
      shared_global_rate_limit: !!env.SEARCH_GATEWAY,
      shared_gateway_shards: env.SEARCH_GATEWAY ? 16 : 0,
      max_concurrent_per_provider: env.SEARCH_GATEWAY ? 64 : null,
      max_reservations_per_second_per_provider: env.SEARCH_GATEWAY ? 320 : null,
      shared_gateway_status: sharedGatewayHealth?.status || (env.SEARCH_GATEWAY ? "unknown" : "not_configured"),
      durable_object_reachable: sharedGatewayHealth?.durableObject?.reachable ?? false,
      shared_gateway_lease_roundtrip: sharedGatewayHealth?.durableObject?.lease_roundtrip ?? false
    },
    search_index_documents: searchIndexDocuments,
    search_sources: searchSourceMetrics ? {
      total: Number(searchSourceMetrics.total) || 0,
      enabled: Number(searchSourceMetrics.enabled) || 0
    } : null,
    latest_search_ingestion: latestIngestion ? {
      scheduled_at: latestIngestion.scheduled_at,
      sources_checked: Number(latestIngestion.sources_checked) || 0,
      documents_indexed: Number(latestIngestion.documents_indexed) || 0,
      created_at: latestIngestion.created_at
    } : null,
    missing,
    checked_at: new Date().toISOString()
  }, 200, origin);
}
