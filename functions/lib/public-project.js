import { checkProjectFiles } from "./project-check.js";

const STATIC_EXTENSIONS = /\.(?:html?|css|js|json|svg|txt|xml|md|webmanifest)$/i;

export function checkPublicProjectFiles(files) {
  const audit = checkProjectFiles(files);
  const errors = [...(audit.errors || [])];
  if (!Array.isArray(files) || !files.length) {
    return { ...audit, passed: false, errors: errors.length ? errors : ["No project files were supplied."] };
  }

  for (const file of files) {
    const path = String(file?.path || "").replace(/\\/g, "/");
    const lower = path.toLowerCase();
    if (/^(?:functions|supabase|migrations|api)\//.test(lower) || lower === "wrangler.toml") {
      errors.push("This project contains backend or deployment files. Public static publishing cannot deploy backend services.");
    }
    if (!STATIC_EXTENSIONS.test(path)) {
      errors.push("Unsupported public static asset type: " + path);
    }
    if (lower.endsWith(".js") && /^\s*(?:import\s|export\s)/m.test(String(file?.content || ""))) {
      errors.push("ES module imports or exports need a build step and are not supported by the static publisher: " + path);
    }
    if (lower === "package.json") {
      try {
        const pkg = JSON.parse(file.content);
        if (pkg?.scripts?.build || pkg?.scripts?.dev || pkg?.scripts?.start) {
          errors.push("This project requires a package build/runtime and cannot be published as a static site without a build pipeline.");
        }
      } catch {
        // The base project checker already reports malformed package.json.
      }
    }
  }

  return {
    ...audit,
    passed: errors.length === 0,
    errors: [...new Set(errors)].slice(0, 20)
  };
}