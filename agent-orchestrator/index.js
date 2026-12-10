import { DurableObject } from "cloudflare:workers";
import { getTextModelName, hasTextModel, runTextModel } from "../functions/lib/open-source-runtime.js";
import { extractUserDesignConstraints } from "../functions/lib/design-constraints.js";
import { checkProjectFiles } from "../functions/lib/project-check.js";
import { isInferenceQuotaError } from "../functions/lib/inference-errors.js";

// Quota-safe fallback: this is deliberately a deterministic structural gate,
// not a claim that an AI reviewer or browser runtime executed the project.
function deterministicQualityFallback(files, prompt, audit) {
  const list = Array.isArray(files) ? files : [];
  const html = list.find(file => String(file?.path || "").toLowerCase() === "index.html");
  const css = list.filter(file => /\.css$/i.test(String(file?.path || "")));
  const js = list.filter(file => /\.(?:js|mjs|cjs)$/i.test(String(file?.path || "")));
  const source = list.map(file => String(file?.content || "")).join("\n");
  const issues = [...(audit?.errors || []), ...(audit?.security_issues || [])];
  if (!html || !/<body\b/i.test(html.content || "") || !/<\/html\s*>/i.test(html.content || "")) {
    issues.push("A complete root index.html document is required.");
  }
  if (!css.length) issues.push("No stylesheet was generated; visual completeness cannot be checked.");
  const promptText = String(prompt || "");
  const asksForInteraction = /\b(?:cart|basket|search|filter|form|button|interactive)\b/i.test(promptText) ||
    /سلة|بحث|تصفية|نموذج|زر|تفاعلي/.test(promptText);
  if (asksForInteraction && !js.length) issues.push("The request includes interactive behavior but no JavaScript file was generated.");
  if (/placeholder|lorem ipsum|coming soon|todo:\s*implement|implementation pending/i.test(source)) {
    issues.push("Placeholder or unfinished implementation text was detected.");
  }
  return {
    verdict: issues.length ? "needs_revision" : "pass",
    score: issues.length ? 55 : 80,
    strengths: issues.length ? [] : [
      "All generated files passed deterministic path, reference, syntax-structure, and static security checks.",
      "A root HTML entry, stylesheet, and required interaction source files are present."
    ],
    issues: issues.slice(0, 20),
    blocking_issues: issues.slice(0, 20),
    required_fixes: issues.slice(0, 20),
    review_mode: "deterministic_quota_fallback",
    model_review_completed: false,
    manual_runtime_test_required: true,
    limitations: [
      "The AI quality reviewer was unavailable because the inference provider quota was exhausted.",
      "This fallback checks source structure and project completeness only; it does not execute the app or prove every requested feature works."
    ],
    delivery_note: issues.length
      ? "Project requires fixes before release."
      : "Structural checks passed. Runtime and feature behavior still require testing."
  };
}
const MAX_INPUT_CHARS = 28000;
