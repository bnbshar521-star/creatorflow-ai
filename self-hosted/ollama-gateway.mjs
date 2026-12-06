import http from "node:http";
import { timingSafeEqual } from "node:crypto";

const PORT = Number(process.env.PORT || 8787);
const UPSTREAM = (process.env.OLLAMA_INTERNAL_URL || "http://ollama:11434").replace(/\/+$/, "");
const TOKEN = process.env.OLLAMA_GATEWAY_TOKEN || "";

if (TOKEN.length < 32) throw new Error("OLLAMA_GATEWAY_TOKEN must contain at least 32 characters.");

function authorized(value = "") {
  const supplied = value.startsWith("Bearer ") ? value.slice(7) : "";
  const a = Buffer.from(supplied);
  const b = Buffer.from(TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
}

const server = http.createServer(async (req, res) => {
  if (!authorized(req.headers.authorization)) {
    res.writeHead(401, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ error: "Unauthorized" }));
    return;
  }
  const url = new URL(req.url || "/", "http://localhost");
  if (req.method === "GET" && url.pathname === "/health") {
    try {
      const upstream = await fetch(\`\${UPSTREAM}/api/tags\`, { signal: AbortSignal.timeout(5000) });
      res.writeHead(upstream.ok ? 200 : 503, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify({ ok: upstream.ok, service: "creatorflow-ollama-gateway" }));
    } catch {
      res.writeHead(503, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify({ ok: false, service: "creatorflow-ollama-gateway" }));
    }
    return;
  }
  if (req.method !== "POST" || url.pathname !== "/api/chat") {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
    return;
  }
  try {
    const upstream = await fetch(\`\${UPSTREAM}/api/chat\`, {
      method: "POST",
      headers: { "content-type": "application/json", "accept": "application/json" },
      body: req,
      duplex: "half",
      signal: AbortSignal.timeout(180000)
    });
    res.writeHead(upstream.status, {
      "content-type": upstream.headers.get("content-type") || "application/json",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    });
    if (!upstream.body) return res.end();
    for await (const chunk of upstream.body) res.write(chunk);
    res.end();
  } catch {
    if (!res.headersSent) res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Local model service unavailable" }));
  }
});
server.listen(PORT, "0.0.0.0", () => console.log(\`CreatorFlow Ollama gateway listening on \${PORT}\`));
