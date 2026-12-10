import { extractUserDesignConstraints } from "../lib/design-constraints.js";
import { checkProjectFiles } from "../lib/project-check.js";
export { extractUserDesignConstraints };

// Authenticated Builder endpoint: architecture, quality review, and real source-code generation.
// This returns code as data; it does not write files to a repository or deploy a project.
const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";

function corsHeaders(origin = "") {
  const allowed = origin === ALLOWED_ORIGIN ||
    /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGIN,
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json; charset=utf-8"
  };
}

function json(data, status = 200, origin = "") {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders(origin) });
}

export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: corsHeaders(request.headers.get("Origin") || "") });
}

export function isOpenSourceRuntimeUnavailable(message) {
  return /no text inference provider is configured|oss_only is enabled|ollama request failed|ollama is not configured|ollama endpoint/i.test(String(message || ""));
}

export function detectBuilderKind(prompt, projectType = "") {
  const request = String(prompt || "");
  const project = String(projectType || "");
  // Commerce projects with real workflows belong to the App Builder.
  if (/full[ -]?stack|e[ -]?commerce|online store|shopping cart|checkout|product catalog|inventory|order management|payment integration|متجر إلكتروني|متجر الكتروني|سلة مشتريات|إدارة الطلبات|ادارة الطلبات|المخزون|بوابة دفع/i.test(request)) return "app_builder";
  if (/mobile app|native app|web app|web application|application|software|saas|dashboard|backend|database|api|تطبيق|برنامج|برامج|منصة|لوحة تحكم|برمجة/i.test(request)) return "app_builder";
  if (/website|web site|landing page|portfolio site|موقع|صفحة هبوط|صفحة ويب/i.test(request)) return "website_builder";
  if (/(^|[_\s-])(mobile_app|native_app|web_app|saas|dashboard|software|application)([_\s-]|$)/i.test(project)) return "app_builder";
  return "website_builder";
}

export function validateGeneratedProject(rawFiles, prompt = "", projectType = "") {
  const audit = checkProjectFiles(rawFiles);
  const errors = [...(audit.errors || [])];
  const files = Array.isArray(rawFiles) ? rawFiles : [];
  const hasHtml = files.some(file => /\\.html?$/i.test(String(file?.path || "")));
  const hasCss = files.some(file => /\\.css$/i.test(String(file?.path || "")));
  const hasJs = files.some(file => /\\.(?:js|mjs|cjs)$/i.test(String(file?.path || "")));
  if (hasHtml && !hasCss) errors.push("A browser project must include a stylesheet (CSS) file.");
  const builderKind = detectBuilderKind(prompt, projectType);
  const needsInteractionCode = builderKind === "app_builder" ||
    /\\b(?:interactive|cart|basket|checkout|search|filter|form|dashboard|admin|crud|button|state management)\\b/i.test(String(prompt || "")) ||
    /سلة|شراء|دفع|بحث|تصفية|نموذج|تفاعلي|لوحة تحكم|إدارة|ادارة|تطبيق|برنامج|منصة/.test(String(prompt || ""));
  if (hasHtml && needsInteractionCode && !hasJs) {
    errors.push("This application request requires a JavaScript implementation file.");
  }

  // Application builds must contain implementation, not merely a shell with
  // three filenames. This gate checks the actual files before review or save.
  if (builderKind === "app_builder") {
    const htmlFile = files.find(file => String(file?.path || "").toLowerCase() === "index.html");
    const cssFile = files.filter(file => /\\.css$/i.test(String(file?.path || ""))).map(file => String(file.content || "")).join("\\n");
    const jsFile = files.filter(file => /\\.(?:js|mjs|cjs)$/i.test(String(file?.path || ""))).map(file => String(file.content || "")).join("\\n");
    const html = String(htmlFile?.content || "");
    if (!htmlFile) errors.push("Application builds must include a root index.html entry point.");
    if (files.length < 3) errors.push("Application builds require separate complete HTML, CSS, and JavaScript files; a single-file shell is not an application.");
    if (html.length < 300) errors.push("The root HTML file is only a shell; generate the actual application interface.");
    if (cssFile.length < 120) errors.push("The stylesheet is missing or too small to implement the application design.");
    if (jsFile.length < 250) errors.push("The JavaScript implementation is missing or too small to implement application behavior.");

    const source = [html, cssFile, jsFile].join("\\n");
    const requested = String(prompt || "");
    const requiredFeatures = [
      ["product catalogue", /(?:product catalog|catalogue|products|product listing|المنتجات|قائمة المنتجات|كتالوج)/i],
      ["product search", /(?:search|بحث)/i],
      ["product filtering", /(?:filter|تصفية|فرز)/i],
      ["shopping cart", /(?:cart|basket|سلة المشتريات|سلة|إضافة للسلة|اضافة للسلة)/i],
      ["checkout", /(?:checkout|إتمام الطلب|اتمام الطلب|إتمام الشراء|اتمام الشراء|الدفع)/i],
      ["admin dashboard", /(?:admin|لوحة التحكم|لوحة الإدارة|لوحة الادارة)/i],
      ["product management", /(?:manage products|product management|إدارة المنتجات|ادارة المنتجات)/i]
    ];
    for (const [label, pattern] of requiredFeatures) {
      if (pattern.test(requested) && !pattern.test(source)) {
        errors.push("The requested " + label + " workflow is not represented in the generated source.");
      }
    }
  }
  return { ...audit, passed: audit.passed && errors.length === 0, errors: errors.slice(0, 30) };
}

export function validateBuilderFiles(rawFiles) {
  const seenPaths = new Set();
  const candidates = Array.isArray(rawFiles) ? rawFiles.slice(0, 20) : [];
  const accepted = candidates.filter((file) => {
    const path = typeof file?.path === "string" ? file.path.trim() : "";
    const content = typeof file?.content === "string" ? file.content : "";
    const baseName = path.split("/").pop().toLowerCase();
    if (!path || path.length > 180 || path.startsWith("/") || path.includes("\\") ||
        /[\u0000-\u001f]/.test(path) ||
        path.split("/").some((part) => !part || part === "." || part === "..") ||
        baseName === ".env" || baseName.startsWith(".env.") || /^secrets?\./i.test(baseName) ||
        !content || content.length > 30000 || seenPaths.has(path)) return false;
    seenPaths.add(path);
    return true;
  });
  const totalCharacters = accepted.reduce((sum, file) => sum + file.content.length, 0);
  const files = totalCharacters <= 120000 ? accepted : [];
  return { files, rejected: Math.max(0, (Array.isArray(rawFiles) ? rawFiles.length : 0) - files.length), totalCharacters };
}

async function callAgent(namespace, actorName, payload, timeoutMs = 60000) {
  if (!namespace || typeof namespace.idFromName !== "function" || typeof namespace.get !== "function") {
    throw new Error("Builder agent binding is not configured.");
  }
  const stub = namespace.get(namespace.idFromName(actorName));
  const response = await stub.fetch("https://creatorflow-agent.internal/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(Math.max(1000, Math.min(Number(timeoutMs) || 60000, 120000)))
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error([result.error || "Builder agent request failed.", result.detail].filter(Boolean).join(": "));
  if (!result.result || result.result.parse_error) throw new Error("Builder agent returned invalid structured output.");
  return result;
}

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  const allowedOrigin = origin === ALLOWED_ORIGIN ||
    /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  if (origin && !allowedOrigin) return json({ error: "Origin not allowed." }, 403, origin);

  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token || token.length > 8192) {
    return json({ error: "Please sign in with Google to use the Builder.", code: "AUTH_REQUIRED" }, 401, origin);
  }

  let authResponse;
  try {
    authResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { "apikey": SUPABASE_PUBLISHABLE_KEY, "Authorization": `Bearer ${token}` }
    });
  } catch {
    return json({ error: "Could not verify your sign-in. Please try again.", code: "AUTH_VERIFY_FAILED" }, 503, origin);
  }
  if (!authResponse.ok) return json({ error: "Your session is invalid or expired. Please sign in again.", code: "AUTH_INVALID" }, 401, origin);
  const user = await authResponse.json().catch(() => null);
  const isGoogleUser = user?.app_metadata?.provider === "google" ||
    (Array.isArray(user?.identities) && user.identities.some((identity) => identity.provider === "google"));
  if (!user?.id || !isGoogleUser) return json({ error: "CreatorFlow accepts Google accounts only.", code: "GOOGLE_ONLY" }, 403, origin);

  let body;
  try { body = await request.json(); }
  catch { return json({ error: "Invalid JSON request." }, 400, origin); }

  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt || prompt.length > 12000) {
    return json({ error: "Describe the website or application (1–12,000 characters).", code: "INVALID_PROMPT" }, 400, origin);
  }
  const projectContext = typeof body?.projectContext === "string" ? body.projectContext.slice(0, 3000) : "";
  const recentHistory = Array.isArray(body?.recentHistory)
    ? body.recentHistory.slice(-4).map((item) => ({
        role: item?.role === "assistant" ? "assistant" : "user",
        content: String(item?.content || "").slice(0, 900)
      }))
    : [];
  const conversationId = typeof body?.conversationId === "string" && /^[A-Za-z0-9._:-]{1,100}$/.test(body.conversationId)
    ? body.conversationId : "builder";
  const actorName = `${user.id}:${conversationId}`;
  const userDesignConstraints = extractUserDesignConstraints(prompt);
  const basePayload = { latestUserMessage: prompt, recentHistory, conversationMemory: projectContext.slice(0, 1500), draftReply: JSON.stringify({ user_design_constraints: userDesignConstraints }) };

  let architecture;
  let architectureError = null;
  try {
    architecture = await callAgent(env.BUILDER_ARCHITECT, actorName, basePayload);
  } catch (firstError) {
    architectureError = firstError;
    const firstErrorText = String(firstError?.message || "");
    if (isOpenSourceRuntimeUnavailable(firstErrorText)) {
      return json({
        error: "The self-hosted open-source AI runtime is not connected or reachable. Configure Ollama on the creatorflow-agent-orchestrator Worker. No managed AI fallback is used in strict open-source mode.",
        code: "OPEN_SOURCE_RUNTIME_NOT_CONNECTED",
        setup_guide: "open-source/BUYER-HANDOFF.md"
      }, 503, origin);
    }
    // Retry transient inference/JSON failures once with a compact request.
    // The Architect has a small output budget; long chat history is not needed
    // to produce the minimum technical plan for a clearly stated build brief.
    try {
      architecture = await callAgent(env.BUILDER_ARCHITECT, actorName, {
        latestUserMessage: prompt.slice(0, 5000),
        recentHistory: [],
        conversationMemory: "",
        draftReply: JSON.stringify({ user_design_constraints: userDesignConstraints, instruction: "Create a concise technical blueprint. Treat every explicit user requirement as binding; preserve requested colors, language, direction, layout, sections, and behavior exactly. Ask if requirements conflict. Return the exact required JSON schema and use the existing stack unless the user explicitly requests another." })
      });
      architectureError = null;
    } catch (retryError) {
      architectureError = retryError;
    }
  }

  // Do not block all code generation when the Architect model is temporarily
  // unavailable or returns malformed JSON. Build a conservative blueprint
  // from the user's explicit brief and the already-configured project stack.
  if (!architecture?.result || architecture.result.parse_error) {
    const rawDetail = String(architectureError?.message || "Unknown Builder Architect failure")
      .replace(/[\r\n\t]+/g, " ")
      .replace(/Bearer\s+[^\s]+/gi, "Bearer [redacted]")
      .slice(0, 240);
    const missingBinding = /binding is not configured/i.test(rawDetail);
    if (missingBinding) {
      return json({
        error: "Builder Architect is not connected to this Pages deployment yet.",
        code: "BUILDER_NOT_CONFIGURED",
        detail: rawDetail
      }, 503, origin);
    }
    const isApp = detectBuilderKind(prompt) === "app_builder";
    architecture = {
      agent: "builder_architect_fallback",
      status: "fallback",
      result: {
        project_type: isApp ? "web_application" : "website",
        project_summary: prompt.slice(0, 500),
        target_users: [],
        requirements: [prompt.slice(0, 900)],
        assumptions: ["Fallback blueprint used because the Architect model did not return valid structured output."],
        stack: {
          frontend: "HTML, CSS and JavaScript",
          backend: isApp ? "Cloudflare Pages Functions" : "",
          database: isApp ? "Supabase" : "",
          hosting: "Cloudflare Pages"
        },
        pages: [{ path: "/", purpose: "Main project entry point", sections: ["Primary user workflow", "Responsive navigation", "Footer"] }],
        security_requirements: isApp ? ["Server-side input validation", "Authenticated access and role checks", "Never expose service-role credentials"] : [],
        risks: ["Fallback architecture is minimal and must be refined during implementation."],
        open_questions: []
      }
    };
  }

  const blueprint = architecture.result;
  const [reviewOutcome, codeOutcome] = await Promise.allSettled([
    callAgent(env.BUILDER_QUALITY, actorName, {
      latestUserMessage: prompt,
      recentHistory: recentHistory.slice(-3),
      draftReply: JSON.stringify({ blueprint, user_design_constraints: userDesignConstraints }).slice(0, 7000)
    }),
    (() => {
      const builderKind = detectBuilderKind(prompt, blueprint.project_type);
      const builderNamespace = builderKind === "app_builder" ? env.APP_BUILDER : env.WEBSITE_BUILDER;
      if (!builderNamespace) return Promise.reject(new Error(builderKind === "app_builder" ? "App Builder binding is not configured." : "Website Builder binding is not configured."));
      return callAgent(builderNamespace, actorName, {
        latestUserMessage: prompt,
        recentHistory: recentHistory.slice(-2),
        conversationMemory: projectContext.slice(0, 700),
        draftReply: JSON.stringify({
          approved_architecture_blueprint: blueprint,
          user_design_constraints: userDesignConstraints,
          instruction: builderKind === "app_builder"
            ? "Implement the application in this approved blueprint. The latest user request and conversation context are the source of truth: preserve every explicit customer requirement exactly, including colors, language, branding, page order, layout, workflows, features, exclusions, and requested technology. Treat them as hard acceptance criteria; never silently substitute your own preference. Use creative judgment only for unspecified details, and return needs_input if requirements conflict. This project runs on CreatorFlow's Cloudflare Pages + Pages Functions + Supabase stack; use that stack by default and do not introduce paid services or closed-source inference APIs. For an online store, implement only the workflows requested and include secure server-side validation for real orders/payments. Include complete coherent files, authorization, validation, and meaningful tests. Never output disconnected snippets or pretend a placeholder is functional. Do not claim execution or deployment."
            : "Implement the responsive website in this approved blueprint as complete semantic HTML, CSS and accessible interactions compatible with the existing Cloudflare Pages deployment. Preserve every explicit customer requirement exactly, especially colors, language, branding, layout, sections, and features. Never substitute a different design preference. Use creative judgment only for unspecified details; ask for clarification if instructions conflict. Do not invent backend behavior or claim execution or deployment."
        }).slice(0, 7000)
      }, 120000).then((result) => ({ ...result, builder_agent: builderKind }));
    })()
  ]);

  const blueprintReview = reviewOutcome.status === "fulfilled" ? reviewOutcome.value.result : {
    verdict: "unavailable",
    issues: ["The independent Builder blueprint review could not complete."]
  };
  let codeGeneration = codeOutcome.status === "fulfilled" ? codeOutcome.value.result : null;
  let codeError = codeOutcome.status === "rejected" ? String(codeOutcome.reason?.message || "Code generation failed.") : null;

  // Large briefs can exhaust the first generation response before it emits
  // the required files array. Retry once with a compact, file-first vertical
  // slice instead of returning a successful HTTP response with no saveable files.
  if (!Array.isArray(codeGeneration?.files) || codeGeneration.files.length === 0) {
    const builderKind = detectBuilderKind(prompt, blueprint.project_type);
    const builderNamespace = builderKind === "app_builder" ? env.APP_BUILDER : env.WEBSITE_BUILDER;
    try {
      const retry = await callAgent(builderNamespace, actorName, {
        latestUserMessage: prompt.slice(0, 5000),
        recentHistory: [],
        conversationMemory: "",
        draftReply: JSON.stringify({
          blueprint: {
            project_type: blueprint.project_type,
            stack: blueprint.stack,
            requirements: (blueprint.requirements || []).slice(0, 8),
            pages: (blueprint.pages || []).slice(0, 5),
            security_requirements: (blueprint.security_requirements || []).slice(0, 5)
          },
          user_design_constraints: userDesignConstraints,
          instruction: "RETRY: preserve every explicit user requirement, especially exact colors, language, direction, layout, requested sections, and behavior. Do not silently change them.  The previous response did not contain usable source files. Return a compact, valid JSON object with a non-empty files array now. Prioritize 4-6 complete, coherent files for the smallest runnable vertical slice. Every file must have path, language, purpose, content. Keep each file concise. Preserve every explicit user requirement, especially exact colors, language, branding, layout, and requested features; do not substitute a different design. Use creative judgment only for unspecified details. Do not return a plan instead of files. Do not claim code was executed or deployed."
        }).slice(0, 5000)
      }, 120000);
      if (Array.isArray(retry.result?.files) && retry.result.files.length) {
        codeGeneration = retry.result;
        codeError = null;
      } else if (!codeError) {
        codeError = "The Builder retry completed but still returned no source files.";
      }
    } catch (retryError) {
      codeError = [codeError, String(retryError?.message || "Code generation retry failed.")].filter(Boolean).join(" | ").slice(0, 400);
    }
  }

  const rawFiles = Array.isArray(codeGeneration?.files) ? codeGeneration.files : [];
  let fileValidation = validateBuilderFiles(rawFiles);
  let boundedFiles = fileValidation.files;

  // Run deterministic source-integrity checks before asking the AI reviewer.
  // Missing assets and truncated entry files are repaired at the source stage,
  // rather than being saved as a broken project for the client to discover.
  const builderKind = detectBuilderKind(prompt, blueprint.project_type);
  const builderNamespace = builderKind === "app_builder" ? env.APP_BUILDER : env.WEBSITE_BUILDER;
  let structuralValidation = validateGeneratedProject(boundedFiles, prompt, blueprint.project_type);
  for (let attempt = 1; attempt <= 3 && !structuralValidation.passed && boundedFiles.length; attempt += 1) {
    try {
      const repair = await callAgent(builderNamespace, actorName, {
        latestUserMessage: prompt,
        recentHistory: [],
        conversationMemory: "",
        reviewFindings: JSON.stringify({
          attempt,
          blocking_errors: structuralValidation.errors,
          security_issues: structuralValidation.security_issues,
          warnings: structuralValidation.warnings
        }).slice(0, 3500),
        draftReply: JSON.stringify({
          task: "REPAIR_PROJECT_FILE_INTEGRITY",
          original_user_request: prompt,
          approved_blueprint: blueprint,
          user_design_constraints: userDesignConstraints,
          current_files: boundedFiles.map(file => ({ path: file.path, content: file.content })),
          required_repairs: structuralValidation.errors,
          instructions: [
            "Repair every listed structural error in the actual source files.",
            "Return complete file contents, never truncated snippets.",
            "Preserve the requested design, language, features, and all working content.",
            "Add every missing local asset using the exact referenced path.",
            "Ensure root index.html is a complete document with closing body and html tags.",
            "For application builds, do not merely repair HTML tags: implement the missing requested workflows in working JavaScript and add or replace complete CSS/JS/HTML files as needed.",
            "For an online store, implement the requested catalogue, search/filter, product details, cart state and quantity updates, checkout form, and admin product CRUD using real event handlers and state changes, not labels or placeholder buttons.",
            "If the backend cannot support real order/payment processing, state that limitation and never pretend a real order or payment occurred.",
            "For interactive projects include the referenced JavaScript and implement requested interactions.",
            "Return only valid JSON with a non-empty files array of path, language, purpose, content.",
            "Do not claim tests, execution, saving, or deployment occurred."
          ]
        }).slice(0, 22000)
      }, 120000);
      if (!Array.isArray(repair.result?.files) || !repair.result.files.length) continue;
      const merged = new Map(boundedFiles.map(file => [file.path, file]));
      for (const file of repair.result.files) {
        if (typeof file?.path === "string" && typeof file?.content === "string") {
          merged.set(file.path, file);
        }
      }
      const nextValidation = validateBuilderFiles([...merged.values()]);
      fileValidation = nextValidation;
      boundedFiles = nextValidation.files;
      // Re-run the full builder contract after every repair, not only the
      // generic link checker. App requests must still contain CSS and JS even
      // when the returned HTML forgot to reference those files.
      structuralValidation = nextValidation.rejected === 0
        ? validateGeneratedProject(boundedFiles, prompt, blueprint.project_type)
        : { passed: false, errors: ["The repair returned unsafe, duplicate, oversized, or excessive files."], warnings: [], security_issues: [], file_count: boundedFiles.length, total_characters: nextValidation.totalCharacters };
    } catch (repairError) {
      codeError = [codeError, "Structural repair " + attempt + " failed: " + String(repairError?.message || "unknown error")].filter(Boolean).join(" | ").slice(0, 500);
    }
  }

  // Review the actual generated source files, not just the architecture blueprint.
  const implementationReviewOutcome = boundedFiles.length
    ? await Promise.allSettled([callAgent(env.BUILDER_QUALITY, actorName, {
        latestUserMessage: prompt,
        recentHistory: recentHistory.slice(-3),
        draftReply: JSON.stringify({
          approved_blueprint: blueprint,
          user_design_constraints: userDesignConstraints,
          generated_files: boundedFiles.map((file) => ({
            path: file.path,
            language: file.language || "",
            purpose: file.purpose || "",
            content: file.content.slice(0, Math.max(180, Math.min(1400, Math.floor(7600 / Math.max(1, boundedFiles.length)))))
          })),
          review_coverage_note: "Every generated file is listed; code excerpts are evenly budgeted across files.",
          rejected_file_count: fileValidation.rejected
        }).slice(0, 9000)
      }, 60000)])
    : [{ status: "rejected", reason: new Error("No valid source files were generated.") }];
  let qualityReview = implementationReviewOutcome[0]?.status === "fulfilled"
    ? implementationReviewOutcome[0].value.result
    : { ...blueprintReview, verdict: "unavailable", issues: ["Generated source files could not be independently reviewed."] };
  if (!structuralValidation.passed) {
    qualityReview = {
      ...(qualityReview || {}),
      verdict: "needs_revision",
      blocking_issues: [...(qualityReview?.blocking_issues || []), ...structuralValidation.errors, ...structuralValidation.security_issues].slice(0, 20),
      recommended_fixes: [...(qualityReview?.recommended_fixes || []), "Repair the project files until deterministic structural validation passes."].slice(0, 20),
      approval_note: "The project was not approved because source-file integrity checks still fail."
    };
  }
  const ready = structuralValidation.passed && qualityReview?.verdict === "pass" && !!codeGeneration &&
    codeGeneration.status !== "blocked" && boundedFiles.length > 0 && fileValidation.rejected === 0;

  // The authenticated chat/workspace client owns persistence after it has
  // saved the generated files to the user's private workspace. Keeping this
  // endpoint generation-only prevents duplicate GitHub commits and retries.
  const execution = { status: ready ? "awaiting_client_save" : "not_attempted" };

  return json({
    status: codeGeneration ? "code_generated" : "blueprint_ready",
    project_type: blueprint.project_type || "web_application",
    builder_kind: detectBuilderKind(prompt, blueprint.project_type),
    blueprint,
    quality_review: qualityReview,
    code_generation: codeGeneration ? {
      summary: codeGeneration.summary || codeGeneration.website_goal || codeGeneration.app_goal || blueprint.project_summary || "",
      builder_agent: codeGeneration.builder_agent || (/app|software|saas|dashboard/i.test(String(blueprint.project_type || "")) ? "app_builder" : "website_builder"),
      architecture: Array.isArray(codeGeneration.architecture) ? codeGeneration.architecture : [],
      files: boundedFiles,
      implementation_steps: Array.isArray(codeGeneration.implementation_steps) ? codeGeneration.implementation_steps : [],
      setup_instructions: Array.isArray(codeGeneration.setup_instructions) ? codeGeneration.setup_instructions : [],
      acceptance_criteria: Array.isArray(codeGeneration.acceptance_criteria) ? codeGeneration.acceptance_criteria : [],
      tests: Array.isArray(codeGeneration.tests) ? codeGeneration.tests : [],
      security_checks: Array.isArray(codeGeneration.security_checks) ? codeGeneration.security_checks : [],
      blockers: Array.isArray(codeGeneration.blockers) ? codeGeneration.blockers : []
    } : null,
    code_generation_error: codeError,
    ready_for_review: ready,
    file_validation: { accepted: boundedFiles.length, rejected: fileValidation.rejected, total_characters: fileValidation.totalCharacters },
    structural_validation: structuralValidation,
    execution,
    files_saved: false,
    tests_executed: false,
    deployed: false,
    note: "This endpoint generates and reviews source files only. The authenticated client saves them to the private workspace and may then request the separate projects-repository backup. Runtime execution, automated tests, preview, and deployment are separate stages."
  }, 200, origin);
}
