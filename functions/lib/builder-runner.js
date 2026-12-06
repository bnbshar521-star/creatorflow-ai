import { normalizeServiceBaseUrl } from "./open-source-runtime.js";

export function validateBuilderRunnerConfig(env = {}) {
  if (!env.BUILDER_RUNNER_URL || !env.BUILDER_RUNNER_TOKEN) {
    return { configured: false, reason: "An isolated Builder runner is not configured." };
  }
  try {
    const baseUrl = normalizeServiceBaseUrl(env.BUILDER_RUNNER_URL);
    if (!env.BUILDER_RUNNER_TOKEN || String(env.BUILDER_RUNNER_TOKEN).length < 32) {
      return { configured: false, reason: "The Builder runner token must contain at least 32 characters." };
    }
    return { configured: true, baseUrl, token: String(env.BUILDER_RUNNER_TOKEN) };
  } catch {
    return { configured: false, reason: "The Builder runner must use a valid HTTPS endpoint." };
  }
}

/**
 * Calls a separately hosted, isolated runner. Generated source is never
 * evaluated inside the Pages Function. The runner must enforce its own
 * container/VM isolation, resource limits, and deny-by-default networking.
 */
export async function runBuilderSandbox(env, files, builderKind = "website_builder") {
  const config = validateBuilderRunnerConfig(env);
  if (!config.configured) return { status: "not_configured", tests_passed: 0, tests_failed: 0, detail: config.reason };
  if (!Array.isArray(files) || files.length === 0 || files.length > 20) {
    return { status: "rejected", tests_passed: 0, tests_failed: 0, detail: "Invalid Builder file set." };
  }
  const response = await fetch(`${config.baseUrl}/v1/validate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.token}` },
    body: JSON.stringify({ files, builder_kind: builderKind, network: "disabled", execution_profile: "untrusted-project" }),
    signal: AbortSignal.timeout(90000)
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || !["passed", "failed"].includes(data.status) ||
      !Number.isInteger(data.tests_passed) || !Number.isInteger(data.tests_failed) ||
      data.tests_passed < 0 || data.tests_failed < 0) {
    throw new Error("The isolated Builder runner returned an invalid or unsuccessful response.");
  }
  return {
    status: data.status,
    tests_passed: data.tests_passed,
    tests_failed: data.tests_failed,
    detail: Array.isArray(data.logs) ? data.logs.map(line => String(line).slice(0, 500)).slice(0, 20) : []
  };
}
