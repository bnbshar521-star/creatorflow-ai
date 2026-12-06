const MAX_FILES = 20;
const MAX_FILE_CHARS = 30000;
const MAX_TOTAL_CHARS = 120000;

function safePath(path) {
  if (typeof path !== "string" || !path || path.length > 180 || path.startsWith("/") ||
      path.includes("\\") || /[\u0000-\u001f]/.test(path)) return false;
  const parts = path.split("/");
  return !parts.some(part => !part || part === "." || part === ".." ||
    part.toLowerCase() === "node_modules" || part.toLowerCase() === ".git" ||
    part.toLowerCase() === ".env" || part.toLowerCase().startsWith(".env."));
}
function normalizeLocalPath(base, reference) {
  const clean = reference.split(/[?#]/, 1)[0];
  if (!clean || clean.startsWith("/") || clean.startsWith("#")) return "";
  const parts = (base ? base.split("/").slice(0, -1) : []).concat(clean.split("/"));
  const result = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") { if (!result.length) return ""; result.pop(); }
    else result.push(part);
  }
  return result.join("/");
}
export function checkProjectFiles(rawFiles) {
  const errors = [];
  const warnings = [];
  if (!Array.isArray(rawFiles) || !rawFiles.length) {
    return { passed: false, errors: ["No project files were supplied."], warnings, file_count: 0, total_characters: 0, missing_references: [] };
  }
  if (rawFiles.length > MAX_FILES) errors.push(`Project contains more than ${MAX_FILES} files.`);
  const files = [];
  const seen = new Set();
  let total = 0;
  for (const file of rawFiles.slice(0, MAX_FILES)) {
    const path = typeof file?.path === "string" ? file.path.trim() : "";
    const content = typeof file?.content === "string" ? file.content : "";
    if (!safePath(path)) { errors.push("Unsafe or invalid file path detected."); continue; }
    if (seen.has(path)) { errors.push(`Duplicate file path: ${path}`); continue; }
    seen.add(path);
    if (!content) { warnings.push(`Empty file: ${path}`); continue; }
    if (content.length > MAX_FILE_CHARS) { errors.push(`File exceeds the 30,000-character limit: ${path}`); continue; }
    total += content.length;
    files.push({ path, content });
  }
  if (total > MAX_TOTAL_CHARS) errors.push("Project exceeds the 120,000-character combined limit.");
  const byPath = new Map(files.map(file => [file.path, file.content]));
  const htmlFiles = files.filter(file => /\.html?$/i.test(file.path));
  const entry = byPath.has("index.html") ? "index.html" : (htmlFiles[0]?.path || "");
  if (!entry && !byPath.has("package.json")) warnings.push("No HTML entry file or package.json was found; this project may need a custom runtime.");
  if (entry) {
    const html = byPath.get(entry) || "";
    if (!/<html\b/i.test(html)) warnings.push(`${entry} has no <html> root element.`);
    if (!/<body\b/i.test(html)) warnings.push(`${entry} has no <body> element.`);
    const refs = [];
    for (const match of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"'#]+)["']/gi)) refs.push(match[1]);
    const missing = [];
    for (const ref of refs) {
      if (/^(?:[a-z]+:|\/\/|data:|blob:|#)/i.test(ref)) continue;
      const resolved = normalizeLocalPath(entry, ref);
      if (resolved && !byPath.has(resolved)) missing.push(ref);
    }
    if (missing.length) warnings.push("Some local HTML assets are not included: " + [...new Set(missing)].slice(0, 8).join(", "));
    const moduleScripts = [...html.matchAll(/<script\b[^>]*type\s*=\s*["']module["'][^>]*>/gi)];
    if (moduleScripts.length) warnings.push("ES module scripts need a bundler or local web server; the built-in static preview cannot execute their imports.");
    if (/\bfetch\s*\(/.test(html)) warnings.push("The HTML contains network calls; the isolated preview blocks external connections.");
  }
  if (byPath.has("package.json")) {
    try {
      const pkg = JSON.parse(byPath.get("package.json"));
      if (!pkg || typeof pkg !== "object" || Array.isArray(pkg)) errors.push("package.json must contain a JSON object.");
      else if (!pkg.scripts || (!pkg.scripts.start && !pkg.scripts.dev && !pkg.scripts.build)) warnings.push("package.json has no start, dev, or build script.");
    } catch { errors.push("package.json contains invalid JSON."); }
  }
  const missingReferences = warnings.filter(item => item.startsWith("Some local HTML assets"));
  return {
    passed: errors.length === 0,
    errors: errors.slice(0, 20),
    warnings: warnings.slice(0, 20),
    file_count: files.length,
    total_characters: total,
    entry_file: entry || null,
    missing_references: missingReferences
  };
}
