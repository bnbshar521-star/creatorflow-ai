const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";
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

export async function onRequestGet({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  if (!allowedOrigin(origin)) return response({ error: "Origin not allowed." }, 403, origin);

  const checks = {
    ai: !!env.AI,
    search_database: !!env.SEARCH_DB,
    builder_tasks: !!env.BUILD_TASKS,
    website_builder: !!env.WEBSITE_BUILDER,
    app_builder: !!env.APP_BUILDER,
    supabase_service_role_secret: typeof env.SUPABASE_SERVICE_ROLE_KEY === "string" && env.SUPABASE_SERVICE_ROLE_KEY.length > 20,
    github_token_secret: typeof env.GITHUB_TOKEN === "string" && env.GITHUB_TOKEN.length > 20,
    dedicated_projects_repository: typeof env.PROJECTS_GITHUB_REPOSITORY === "string" && env.PROJECTS_GITHUB_REPOSITORY.includes("/") && env.PROJECTS_GITHUB_REPOSITORY !== "bnbshar521-star/creatorflow-ai"
  };
  const missing = Object.entries(checks).filter(([, ready]) => !ready).map(([name]) => name);
  return response({
    service: "CreatorFlow AI",
    status: missing.length ? "needs_configuration" : "ready",
    checks,
    missing,
    checked_at: new Date().toISOString()
  }, 200, origin);
}
