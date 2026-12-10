import test from "node:test";
import assert from "node:assert/strict";
import { detectBuilderKind, extractUserDesignConstraints, isOpenSourceRuntimeUnavailable, validateBuilderFiles, validateGeneratedProject } from "../functions/api/build-plan.js";
import { isInferenceQuotaError } from "../functions/lib/inference-errors.js";
import { checkProjectFiles } from "../functions/lib/project-check.js";

test("recognizes quota and rate-limit errors across provider wording variants", () => {
  assert.equal(isInferenceQuotaError("Error 4006: request quota reached"), true);
  assert.equal(isInferenceQuotaError("You have used up your daily free allocation of 10,000 tokens"), true);
  assert.equal(isInferenceQuotaError("You have used up your daily fee allocation of 10,000 tokens"), true);
  assert.equal(isInferenceQuotaError("quota exceeded for this account"), true);
  assert.equal(isInferenceQuotaError("429 rate limit reached"), true);
  assert.equal(isInferenceQuotaError("Invalid JSON returned by the model"), false);
});

test("routes Arabic website requests to the Website Builder", () => {
  assert.equal(detectBuilderKind("ابني موقع تعريفي لشركتي"), "website_builder");
});

test("routes Arabic apps and software requests to the App Builder", () => {
  assert.equal(detectBuilderKind("بدي تطبيق لإدارة المهام"), "app_builder");
  assert.equal(detectBuilderKind("أنشئ برنامج لإدارة المخزون"), "app_builder");
  assert.equal(detectBuilderKind("Create a SaaS dashboard"), "app_builder");
});

test("uses the project type when the prompt is ambiguous", () => {
  assert.equal(detectBuilderKind("Build my idea", "web_application"), "app_builder");
});

test("rejects incomplete generated projects before they can pass quality review", () => {
  const audit = checkProjectFiles([{ path: "index.html", content: "<!doctype html><html><head><link rel=\"stylesheet\" href=\"style.css\"></head><body><script src=\"app.js\"></script>" }]);
  assert.equal(audit.passed, false);
  assert.ok(audit.errors.some(error => /closing <\/body>/i.test(error)));
  assert.ok(audit.errors.some(error => /Missing local HTML assets/.test(error)));
});

test("requires complete CSS and JavaScript assets for application builds", () => {
  const html = "<!doctype html><html><head></head><body><main>App</main></body></html>";
  const audit = validateGeneratedProject([{ path: "index.html", content: html }], "أنشئ منصة ويب لإدارة الطلبات", "web_application");
  assert.equal(audit.passed, false);
  assert.ok(audit.errors.some(error => /stylesheet/i.test(error)));
  assert.ok(audit.errors.some(error => /JavaScript implementation/i.test(error)));
});

test("rejects a single-file application shell even when HTML is structurally valid", () => {
  const html = "<!doctype html><html><head><title>Store</title></head><body><main>متجري</main></body></html>";
  const audit = validateGeneratedProject([{ path: "index.html", content: html }], "أنشئ منصة تجارة إلكترونية فيها المنتجات والبحث والتصفية وسلة المشتريات وإتمام الطلب ولوحة التحكم وإدارة المنتجات", "web_application");
  assert.equal(audit.passed, false);
  assert.ok(audit.errors.some(error => /separate complete HTML, CSS, and JavaScript/i.test(error)));
  assert.ok(audit.errors.some(error => /JavaScript implementation/i.test(error)));
});

test("rejects application files that omit requested commerce workflows", () => {
  const files = [
    { path: "index.html", content: "<!doctype html><html><head><link rel=\\"stylesheet\\" href=\\"style.css\\"></head><body><main>" + "Store interface ".repeat(30) + "</main><script src=\\"app.js\\"></script></body></html>" },
    { path: "style.css", content: "body{font-family:Arial} " + "main{display:grid;gap:1rem} ".repeat(8) },
    { path: "app.js", content: "const products=[]; function renderProducts(){ return products; } " + "/* implementation */ ".repeat(20) }
  ];
  const audit = validateGeneratedProject(files, "أنشئ منصة تجارة إلكترونية فيها المنتجات والبحث والتصفية وسلة المشتريات وإتمام الطلب ولوحة التحكم وإدارة المنتجات", "web_application");
  assert.equal(audit.passed, false);
  assert.ok(audit.errors.some(error => /shopping cart workflow/i.test(error)));
  assert.ok(audit.errors.some(error => /checkout workflow/i.test(error)));
  assert.ok(audit.errors.some(error => /admin dashboard workflow/i.test(error)));
});

test("accepts valid project files and rejects unsafe or duplicate paths", () => {
  const result = validateBuilderFiles([
    { path: "index.html", content: "<main>Hello</main>" },
    { path: "../private.txt", content: "no" },
    { path: ".env", content: "secret" },
    { path: "index.html", content: "duplicate" }
  ]);
  assert.deepEqual(result.files.map(file => file.path), ["index.html"]);
  assert.equal(result.rejected, 3);
});

test("rejects a project whose accepted files exceed the aggregate limit", () => {
  const result = validateBuilderFiles(
    ["a", "b", "c", "d", "e"].map((name) => ({
      path: name + ".txt",
      content: name.repeat(30000)
    }))
  );
  assert.equal(result.files.length, 0);
  assert.equal(result.rejected, 5);
});

test("extracts explicit design constraints without overriding the user's choices", () => {
  const result = extractUserDesignConstraints("صمم الموقع باللون الأحمر وخلفية بيضاء وباللغة العربية واتجاه RTL");
  assert.ok(result.explicit_colors.includes("أحمر"));
  assert.ok(result.explicit_colors.includes("بيضاء"));
  assert.equal(result.explicit_direction, "rtl");
  assert.match(result.precedence_rule, /explicit requirements are binding/i);
  assert.match(result.original_user_brief, /اللون الأحمر/);
});

test("keeps English color constraints and does not invent a direction", () => {
  const result = extractUserDesignConstraints("Build a black and blue landing page");
  assert.ok(result.explicit_colors.includes("black"));
  assert.ok(result.explicit_colors.includes("blue"));
  assert.equal(result.explicit_direction, null);
});

test("identifies missing or failed self-hosted inference as a setup blocker", () => {
  assert.equal(isOpenSourceRuntimeUnavailable("No text inference provider is configured."), true);
  assert.equal(isOpenSourceRuntimeUnavailable("OSS_ONLY is enabled, but OLLAMA_BASE_URL is not configured."), true);
  assert.equal(isOpenSourceRuntimeUnavailable("Agent inference failed: Ollama request failed (502)."), true);
  assert.equal(isOpenSourceRuntimeUnavailable("Builder agent binding is not configured."), false);
});
