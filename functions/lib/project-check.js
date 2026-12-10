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
  const clean = String(reference || "").split(/[?#]/, 1)[0];
  if (!clean || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(clean)) return "";
  const parts = (clean.startsWith("/") ? [] : (base ? base.split("/").slice(0, -1) : []))
    .concat(clean.replace(/^\//, "").split("/"));
  const result = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") { if (!result.length) return ""; result.pop(); }
    else result.push(part);
  }
  return result.join("/");
}

function localBaseDirectory(html, htmlPath) {
  const match = html.match(/<base\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/i);
  if (!match) return htmlPath;
  const href = match[1].trim();
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return null;
  const resolved = normalizeLocalPath(htmlPath, href);
  return resolved ? resolved + "/" : htmlPath;
}

function isUnsafeReference(reference) {
  return /^(?:javascript|vbscript|file):/i.test(String(reference || "").trim()) ||
    /^data\s*:\s*text\/html/i.test(String(reference || "").trim());
}

function sourceStructureIssues(path, content) {
  const issues = [];
  const isJavaScript = /\.(?:js|mjs|cjs)$/i.test(path);
  const isCss = /\.css$/i.test(path);
  if (!isJavaScript && !isCss) return issues;

  // Lightweight lexical integrity check; never executes untrusted project code.
  let state = "code";
  let escaped = false;
  const delimiters = [];
  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i];
    const next = content[i + 1];

    if (state === "single" || state === "double" || state === "template") {
      if (escaped) { escaped = false; continue; }
      if (ch === "\\") { escaped = true; continue; }
      if (state === "single" && ch === "'") state = "code";
      else if (state === "double" && ch === '"') state = "code";
      else if (state === "template" && ch === "\`") state = "code";
      else if (state === "template" && ch === "$" && next === "{") {
        delimiters.push("TEMPLATE_EXPR");
        state = "code";
        i += 1;
      }
      continue;
    }

    if (state === "line_comment") {
      if (ch === "\n") state = "code";
      continue;
    }
    if (state === "block_comment") {
      if (ch === "*" && next === "/") { state = "code"; i += 1; }
      continue;
    }

    if (ch === "'") { state = "single"; continue; }
    if (ch === '"') { state = "double"; continue; }
    if (isJavaScript && ch === "\`") { state = "template"; continue; }
    if (isJavaScript && ch === "/" && next === "/") { state = "line_comment"; i += 1; continue; }
    if (ch === "/" && next === "*") { state = "block_comment"; i += 1; continue; }

    if (ch === "{") delimiters.push("{");
    else if (ch === "}") {
      const top = delimiters.pop();
      if (top === "TEMPLATE_EXPR") state = "template";
      else if (top !== "{") {
        issues.push("contains an unmatched closing brace");
        break;
      }
    }
  }

  if (state === "single" || state === "double") issues.push("ends inside an unfinished string");
  if (state === "template") issues.push("ends inside an unfinished template literal");
  if (state === "block_comment") issues.push("ends inside an unfinished block comment");
  if (delimiters.length) issues.push("contains an unclosed code block or template expression");
  if (isCss && content.trim() && !content.trim().endsWith("}")) {
    issues.push("stylesheet does not end at a complete CSS rule");
  }
  return issues.map(issue => path + " " + issue + ".");
}


function htmlStructureIssues(path, html) {
  const issues = [];
  // Ignore comments and raw-text contents so markup-like text in scripts/styles
  // is not mistaken for real document elements.
  const source = String(html || "")
    .replace(/<!--[\\s\\S]*?-->/g, " ")
    .replace(/<(script|style)\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>/gi, " ");
  if (/<[^>]*$/.test(source.trim())) {
    issues.push(path + " ends with an incomplete HTML tag.");
  }

  const paired = new Set([
    "html", "head", "body", "main", "header", "nav", "section", "article",
    "aside", "footer", "div", "form", "fieldset", "table", "caption",
    "thead", "tbody", "tfoot", "tr", "ul", "ol", "select", "details",
    "dialog", "template"
  ]);
  const stack = [];
  for (const match of source.matchAll(/<\\/?([a-z][a-z0-9:-]*)\\b[^>]*>/gi)) {
    const token = match[0];
    const tag = match[1].toLowerCase();
    if (!paired.has(tag)) continue;
    if (/^<\\//.test(token)) {
      const index = stack.lastIndexOf(tag);
      if (index < 0) {
        issues.push(path + " contains an unmatched closing </" + tag + "> tag.");
      } else {
        if (index !== stack.length - 1) {
          issues.push(path + " closes </" + tag + "> before closing <" + stack[stack.length - 1] + ">.");
        }
        stack.splice(index, 1);
      }
    } else if (!/\\/\\s*>$/.test(token)) {
      stack.push(tag);
    }
  }
  if (stack.length) {
    issues.push(path + " contains unclosed HTML container tags: " + stack.slice(-6).map(tag => "<" + tag + ">").join(", ") + ".");
  }
  return issues;
}

function htmlReferences(html) {
  const refs = [];
  const attributes = /\b(src|href|poster|action|formaction|xlink:href)\s*=\s*(["'])(.*?)\2/gi;
  for (const match of html.matchAll(attributes)) refs.push({ attribute: match[1].toLowerCase(), value: match[3].trim() });
  for (const match of html.matchAll(/\bsrcset\s*=\s*(["'])(.*?)\1/gi)) {
    for (const candidate of match[2].split(",")) {
      const value = candidate.trim().split(/\s+/)[0];
      if (value) refs.push({ attribute: "srcset", value });
    }
  }
  return refs;
}

export function checkProjectFiles(rawFiles) {
  const errors = [];
  const warnings = [];
  const securityIssues = [];
  if (!Array.isArray(rawFiles) || !rawFiles.length) {
    return { passed: false, errors: ["No project files were supplied."], warnings, security_issues: securityIssues, file_count: 0, total_characters: 0, missing_references: [] };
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
  for (const file of files) errors.push(...sourceStructureIssues(file.path, file.content));
  const byPath = new Map(files.map(file => [file.path, file.content]));
  const htmlFiles = files.filter(file => /\.html?$/i.test(file.path));
  const entry = byPath.has("index.html") ? "index.html" : (htmlFiles[0]?.path || "");
  if (!byPath.has("index.html")) errors.push("Missing root index.html entry file required for direct preview.");

  for (const htmlFile of htmlFiles) {
    const htmlPath = htmlFile.path;
    const html = htmlFile.content;
    errors.push(...htmlStructureIssues(htmlPath, html));
    if (htmlPath === entry && !/<html\b/i.test(html)) errors.push(htmlPath + " has no <html> root element.");
    if (htmlPath === entry && !/<body\b/i.test(html)) errors.push(htmlPath + " has no <body> element.");
    if (htmlPath === entry && !/<\/body\s*>/i.test(html)) errors.push(htmlPath + " has no closing </body> tag.");
    if (htmlPath === entry && !/<\/html\s*>/i.test(html)) errors.push(htmlPath + " has no closing </html> tag.");
    const baseDirectory = localBaseDirectory(html, htmlPath);
    const baseMatch = html.match(/<base\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/i);
    const refs = htmlReferences(html);
    const missing = [];
    const ids = new Set();
    for (const match of html.matchAll(/\bid\s*=\s*(["'])(.*?)\1/gi)) {
      const id = match[2];
      if (ids.has(id)) warnings.push(`Duplicate HTML id "${id}" in ${htmlPath}.`);
      ids.add(id);
    }

    for (const ref of refs) {
      if (baseMatch && ref.attribute === "href" && ref.value === baseMatch[1].trim()) continue;
      if (isUnsafeReference(ref.value)) {
        securityIssues.push(`Unsafe ${ref.attribute} URL in ${htmlPath}: ${ref.value.slice(0, 100)}`);
        continue;
      }
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref.value)) continue;
      if (baseDirectory === null) continue;
      const resolved = normalizeLocalPath(baseDirectory, ref.value);
      if (resolved && !byPath.has(resolved)) missing.push(ref.value);
      let fragment = ref.value.includes("#") ? ref.value.split("#").pop() : "";
      if (fragment) {
        try { fragment = decodeURIComponent(fragment); }
        catch { warnings.push(`Malformed URL fragment in ${htmlPath}: ${ref.value.slice(0, 100)}`); fragment = ""; }
      }
      if (fragment && resolved && byPath.has(resolved) && /\.html?$/i.test(resolved)) {
        const targetHtml = byPath.get(resolved);
        const targetIds = new Set([...targetHtml.matchAll(/\bid\s*=\s*(["'])(.*?)\1/gi)].map(match => match[2]));
        if (targetIds.size && !targetIds.has(fragment)) warnings.push(`Anchor "#${fragment}" was not found in ${resolved} (linked from ${htmlPath}).`);
      }
    }
    if (missing.length) errors.push("Missing local HTML assets in " + htmlPath + ": " + [...new Set(missing)].slice(0, 8).join(", "));

    for (const match of html.matchAll(/<a\b([^>]*)>/gi)) {
      const attrs = match[1];
      if (/\btarget\s*=\s*["']_blank["']/i.test(attrs) && !/\brel\s*=\s*["'][^"']*\bnoopener\b/i.test(attrs)) {
        securityIssues.push(`External-window link in ${htmlPath} should include rel="noopener noreferrer".`);
      }
    }
    const moduleScripts = [...html.matchAll(/<script\b[^>]*type\s*=\s*["']module["'][^>]*>/gi)];
    if (moduleScripts.length) errors.push("ES module scripts need a build runtime; direct preview requires classic JavaScript files with local references.");
    if (/\bfetch\s*\(/.test(html)) warnings.push("The HTML contains network calls; the isolated preview blocks external connections.");
  }

  for (const cssFile of files.filter(file => /\.css$/i.test(file.path))) {
    const refs = [];
    for (const match of cssFile.content.matchAll(/(?:url\(\s*|@import\s+)[\"']?([^\"'\)\s;]+)[\"']?\s*\)?/gi)) refs.push(match[1]);
    const missing = refs.filter(ref => !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#|data:|blob:)/i.test(ref))
      .map(ref => normalizeLocalPath(cssFile.path, ref)).filter(path => path && !byPath.has(path));
    if (missing.length) errors.push("Missing local CSS assets in " + cssFile.path + ": " + [...new Set(missing)].slice(0, 8).join(", "));
    for (const ref of refs.filter(isUnsafeReference)) securityIssues.push(`Unsafe CSS resource URL in ${cssFile.path}: ${ref.slice(0, 100)}`);
  }

  for (const scriptFile of files.filter(file => /\.(?:js|mjs|cjs)$/i.test(file.path))) {
    if (/\beval\s*\(|\bnew\s+Function\s*\(/.test(scriptFile.content)) {
      securityIssues.push(`Dynamic code execution pattern found in ${scriptFile.path}; review before running this project.`);
    }
    if (/\bdocument\.write\s*\(/.test(scriptFile.content)) warnings.push(`document.write() found in ${scriptFile.path}; it can replace the document during loading.`);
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
    passed: errors.length === 0 && securityIssues.length === 0,
    errors: errors.slice(0, 20),
    warnings: warnings.slice(0, 20),
    security_issues: securityIssues.slice(0, 20),
    file_count: files.length,
    total_characters: total,
    entry_file: entry || null,
    missing_references: missingReferences
  };
}
