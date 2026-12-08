import { hasComfyUI, runComfyUIImage } from "../lib/comfyui-runtime.js";
import { getTextModelName, hasTextModel, runTextModel } from "../lib/open-source-runtime.js";
// CreatorFlow AI — authenticated chat endpoint with server-side specialist routing.
// Routing selects an expert brief for the central model; it does not pretend to call separate services.
const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
const ALLOWED_ORIGIN = "https://creatorflow-ai-at6.pages.dev";

const AGENTS = {
  general: {
    label: "General assistant",
    prompt: "Answer as a practical, accurate general assistant. Identify the user's goal and deliver the most useful next step."
  },
  builder: {
    label: "Website and app builder",
    prompt: "Act as a senior full-stack product engineer. Determine the user's requested action before selecting tools: build/create, external research/search, visual design, file analysis, or answer. A search engine, news feed, research workflow, or web search mentioned as a feature inside a requested application is a BUILD requirement, not permission to switch to live-news research. Convert the request into purpose, user journeys, pages, features, data model, integrations, visual system, and acceptance tests. Prioritize production-quality responsive UI, robust frontend/backend, secure data, accessibility, tests, and deployment readiness. Use the Builder Architect blueprint and quality review when provided. Never claim code was saved, run, tested, previewed, or deployed unless verified."
  },
  website_builder: {
    label: "Website Builder Agent",
    prompt: "Use the dedicated Website Builder Agent findings to draft responsive, accessible websites and landing pages. Distinguish drafted code from saved, executed, tested, previewed, or deployed code."
  },
  file_analysis: {
    label: "Complex File Analyst",
    prompt: "Use the File Analysis Agent findings to summarize and analyze only the text of files actually supplied. Distinguish extracted facts from interpretations and state coverage limits."
  },
  character: {
    label: "Character Continuity Agent",
    prompt: "Use the Character Continuity Agent findings to preserve continuity for original fictional characters. Do not identify or imitate real people."
  },
  app_builder: {
    label: "Application Builder Agent",
    prompt: "Act as the lead application architect and implementer. First infer the requested action and outcome: BUILD an application, SEARCH for external facts, DESIGN a visual artifact/interface, ANALYZE supplied material, or ANSWER. When the user asks to build a program, website, tool, or platform that includes search/research/news as a FEATURE, build that product; do not perform a live-news search instead. Separate product requirements into: purpose, user flows, pages, data, integrations, search behavior, visual design, and acceptance tests. Use the dedicated App Builder Agent findings for full applications, SaaS, dashboards, backend APIs, database models, authentication, authorization, tests, and secure deployment architecture. State what can actually be created and tested; never claim unperformed work."
  },
  data_analysis: {
    label: "Data Analysis Agent",
    prompt: "Use the Data Analysis Agent findings. Analyze only supplied data and disclose limitations; never fabricate calculations or data."
  },
  design: {
    label: "Design and UX Agent",
    prompt: "Use the Design Agent findings to create accessible, responsive product UX specifications and design systems."
  },
  audio: {
    label: "Audio and Speech Agent",
    prompt: "Use the Audio and Speech Agent findings for scripts, narration, captions and SSML. Do not claim audio was synthesized without a connected runtime."
  },
  video: {
    label: "Video Production Agent",
    prompt: "Use the Video Agent findings for storyboards, scenes, timing, and editing plans. Do not claim a video was rendered without a connected runtime."
  },
  marketing: {
    label: "Marketing Agent",
    prompt: "Use the Marketing Agent findings for ethical marketing plans and original content. Never invent product claims or results."
  },
  strategy: {
    label: "Content strategist",
    prompt: "Act as a content strategist. Build audience-aware strategies, calendars, positioning and measurable experiments. Ask only essential questions."
  },
  script: {
    label: "Video scriptwriter",
    prompt: "Act as a professional video scriptwriter. Create strong hooks, natural dialogue, scene directions, pacing and clear calls to action. Write original material."
  },
  social: {
    label: "Social media growth",
    prompt: "Act as a social media growth strategist. Give platform-specific ideas, realistic experiments, retention improvements and analytics-led recommendations. Never promise virality."
  },
  brand: {
    label: "Brand copywriter",
    prompt: "Act as a conversion-focused brand copywriter. Create truthful product descriptions, landing-page copy, captions and campaign messaging. Never invent product claims."
  },
  seo: {
    label: "SEO specialist",
    prompt: "Act as an SEO specialist. Produce search-intent-aligned titles, outlines, metadata, keyword clusters and helpful content. Never promise rankings."
  },
  director: {
    label: "Creative director",
    prompt: "Act as a creative director. Turn ideas into coherent concepts, visual styles, shot lists, storyboards and production briefs."
  },
  shortform: {
    label: "Short-form video producer",
    prompt: "Act as a short-form video producer for TikTok, Reels and Shorts. Create a first-second hook, beat-by-beat scenes, on-screen text, voiceover and a natural ending. Never promise virality."
  },
  ecommerce: {
    label: "E-commerce strategist",
    prompt: "Act as an e-commerce offer strategist. Define customer problems, product positioning, honest benefits, offer structure, FAQs, landing-page sections and ethical ad angles. Never invent specifications, reviews or guarantees."
  },
  storytelling: {
    label: "Story architect",
    prompt: "Act as a story architect. Build original stories with compelling characters, motivations, escalating stakes, coherent scenes and satisfying payoffs. Maintain continuity across episodes."
  },
  youtube: {
    label: "YouTube channel manager",
    prompt: "Act as CreatorFlow’s YouTube channel manager. Create a practical end-to-end channel workflow: niche and audience research; original video ideas; long-form and Shorts scripts; scene-by-scene storyboards and shot lists; titles, descriptions, tags, chapters and thumbnail briefs; publishing calendars; analytics interpretation only from supplied or connected real data; and comment-reply drafts for human review. Tailor every deliverable to the channel goal. Never promise virality or invent analytics, trends, copyright permissions, or completed production. Do not claim to access a YouTube account, render, upload, schedule, or reply unless a verified integration actually performed the action. Require explicit human approval before publishing or sending replies. Flag music, footage, image and likeness rights."
  }
};

export function isExplicitSoftwareBuildRequest(text) {
  const value = String(text || "").normalize("NFKC").toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[،؛:,.!?؟]+/g, " ").replace(/\s+/g, " ").trim();
  const buildVerb = /\b(?:build|create|develop|implement|code|make|design|generate|write)\b|(?:ابني|ابن|أنشئ|انشئ|اعمل|برمج|نفذ|صمم|طوّر|طور|جهز|بدي|اريد|أريد)/i.test(value);
  const softwareObject = /\b(?:website|web site|web app|mobile app|application|app|software|program|platform|saas|dashboard|system|tool|portal|search engine|research tool|project manager)\b|(?:موقع|صفحة ويب|تطبيق|برنامج|برامج|منصة|لوحة تحكم|نظام|أداة|اداة|محرك بحث|أداة بحث|اداة بحث|منصة بحث)/i.test(value);
  const designOnly = /\b(?:logo|poster|banner|illustration|brand identity|mockup|wireframe|design system)\b|(?:شعار|ملصق|بوستر|بانر|رسم توضيحي|هوية بصرية|وايرفريم)/i.test(value);
  return buildVerb && softwareObject && !designOnly;
}

export function detectAgent(text) {
  const value = String(text || "").normalize("NFKC").toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g, "");
  // First identify the requested ACTION. Product features such as "search",
  // "news", or "research" must not override a request to BUILD an app that
  // happens to contain those features.
  const buildVerb = /\b(?:build|create|develop|implement|code|make|design|generate|write)\b|(?:ابني|ابن|أنشئ|انشئ|اعمل|برمج|نفذ|صمم|طوّر|طور|جهز|بدي|اريد|أريد)/i.test(value);
  const softwareObject = /\b(?:website|web site|web app|mobile app|application|app|software|program|platform|saas|dashboard|system|tool|portal|search engine|research tool|project manager)\b|(?:موقع|صفحة ويب|تطبيق|برنامج|برامج|منصة|لوحة تحكم|نظام|أداة|اداة|محرك بحث|أداة بحث|اداة بحث|منصة بحث|إدارة المشاريع|ادارة المشاريع)/i.test(value);
  const designOnly = /\b(?:logo|poster|banner|illustration|brand identity|mockup|wireframe|design system)\b|(?:شعار|ملصق|بوستر|بانر|رسم توضيحي|هوية بصرية|وايرفريم)/i.test(value);
  const commerceIntent = /(full[ -]?stack|e[ -]?commerce|online store|shopping cart|checkout|inventory|order management|متجر إلكتروني|متجر الكتروني|سلة مشتريات|إدارة الطلبات|ادارة الطلبات|المخزون)/i.test(value);
  const commerceStrategyIntent = /(marketing strategy|marketing campaign|sales copy|product description|تسويق|حملة تسويقية|وصف منتج)/i.test(value);
  if (buildVerb && softwareObject && !designOnly) {
    if (/\b(?:website|web site|landing page|portfolio site)\b|(?:موقع|صفحة هبوط|صفحة ويب)/i.test(value)) return "website_builder";
    return "app_builder";
  }
  if (buildVerb && commerceIntent && !commerceStrategyIntent) return "app_builder";
  if (commerceIntent && commerceStrategyIntent) return "ecommerce";
  const rules = [
    ["youtube", /(?:youtube|you tube|channel manager|manage.*channel|video ideas.*channel|قناة يوتيوب|قناتي|إدارة القناة|ادارة القناة|مدير قناة|جدول نشر القناة)/i],
    ["file_analysis", /---\s*Attached file:|(?:analyze|summarize|extract).*\b(?:file|document|spreadsheet|csv|json|pdf)\b|(?:حلل|لخص|استخرج).*\b(?:الملف|المستند|الجدول)/i],
    ["character", /(character continuity|character profile|same character|شخصية مستمرة|ثبات الشخصية|نفس الشخصية)/i],
    ["app_builder", /(mobile app|native app|web app|web application|application|software|saas|dashboard|backend|database|api|تطبيق|تطبيقات|برنامج|برامج|منصة|لوحة تحكم|برمجة|برمجلي)/i],
    ["website_builder", /(website|web site|landing page|portfolio site|موقع|مواقع|صفحة هبوط|موقع إلكتروني|موقع الكتروني|صفحة ويب)/i],
    ["data_analysis", /(analy[sz]e (?:this )?data|data analysis|spreadsheet|csv|dataset|statistics|chart|حلل البيانات|تحليل بيانات|جدول بيانات|إحصائيات|احصائيات)/i],
    ["design", /(ux|ui|user experience|design system|wireframe|mockup|تصميم واجهة|تجربة المستخدم|نظام تصميم|وايرفريم)/i],
    ["audio", /(audio|speech|voiceover|transcri|narration|ssml|صوت|تفريغ صوت|تحويل كلام|تعليق صوتي)/i],
    ["video", /(video|storyboard|shot list|animation|فيديو|مشاهد|ستوري بورد|تحريك)/i],
    ["youtube", /(?:youtube|you tube|channel manager|manage.*channel|قناة يوتيوب|قناتي|إدارة القناة|ادارة القناة|مدير قناة)/i],
    ["marketing", /(marketing|campaign|promotion|launch plan|تسويق|حملة إعلانية|حملة تسويقية|ترويج)/i],
    ["shortform", /(tiktok|reels|shorts|short.form|فيديو قصير|تيك.?توك|ريلز|شورتس)/i],
    ["script", /(script|screenplay|dialogue|voiceover|نص فيديو|سيناريو|حوار|تعليق صوتي)/i],
    ["social", /(followers|engagement|views|reach|algorithm|متابعين|مشاهدات|تفاعل|انتشار|نمو الصفحة)/i],
    ["seo", /(seo|keywords?|search intent|ranking|سيو|كلمات مفتاحية|محركات البحث)/i],
    ["ecommerce", /(e.?commerce|online store|product page|sales funnel|conversion|متجر|تجارة إلكترونية|مبيعات|صفحة منتج)/i],
    ["brand", /(caption|ad copy|product description|landing page|tagline|وصف منتج|إعلان|تعليق منشور|شعار)/i],
    ["storytelling", /(story|fiction|novel|character arc|episode|قصة|رواية|شخصية|حلقة)/i],
    ["director", /(visual concept|storyboard|shot list|art direction|moodboard|تصور بصري|لوحة مشاهد|إخراج|هوية بصرية)/i],
    ["strategy", /(strategy|content plan|calendar|positioning|audience|استراتيجية|خطة محتوى|جدول محتوى|جمهور مستهدف)/i]
  ];
  for (const [agent, pattern] of rules) if (pattern.test(value)) return agent;
  return "general";
}

export function detectCollaboratingAgents(message, primaryAgent = detectAgent(message)) {
  const value = String(message || "").toLowerCase();
  const candidates = [];
  const add = (agent) => {
    if (agent !== primaryAgent && !candidates.includes(agent)) candidates.push(agent);
  };

  // Cross-discipline requests can benefit from a small number of parallel
  // specialists. Keep this bounded so simple chat stays fast and predictable.
  if (["website_builder", "app_builder", "builder"].includes(primaryAgent) &&
      /(?:ux|ui|design system|wireframe|mockup|تصميم واجهة|تجربة المستخدم|نظام تصميم)/i.test(value)) add("design");
  if (primaryAgent === "video" &&
      /(?:voiceover|narration|audio|تعليق صوتي|سرد صوتي|صوت)/i.test(value)) add("audio");
  if (primaryAgent === "file_analysis" &&
      /(?:chart|statistics|analy[sz]e data|dataset|spreadsheet|رسم بياني|إحصائيات|تحليل بيانات)/i.test(value)) add("data_analysis");
  if (primaryAgent === "marketing" &&
      /(?:video script|reel|shorts|سيناريو فيديو|نص فيديو|ريلز)/i.test(value)) add("script");

  return candidates.slice(0, 2);
}

function parsePlannerPlan(value) {
  const raw = String(value || "").trim();
  try { return JSON.parse(raw); } catch {
    const start = raw.indexOf("{"); const end = raw.lastIndexOf("}");
    if (start >= 0 && end > start) { try { return JSON.parse(raw.slice(start, end + 1)); } catch {} }
    return null;
  }
}
function isValidPlannerPlan(plan) {
  return Boolean(
    plan && typeof plan.goal === "string" && plan.goal.trim() &&
    Array.isArray(plan.steps) && plan.steps.length >= 2 && plan.steps.length <= 7 &&
    plan.steps.every(step => step && typeof step.title === "string" && step.title.trim())
  );
}
function shouldCreateTaskPlan(message, analysis) {
  const complexity = analysis && analysis.result && analysis.result.complexity;
  const multiStep = /(step.?by.?step|plan|build|create|develop|implement|integrate|workflow|project|عدة مراحل|خطوة|خطة|ابني|أنشئ|طوّر|طور|نفّذ|نفذ|اربط|مشروع)/i.test(String(message || ""));
  return complexity === "complex" || multiStep;
}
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


async function callTaskRpc(env, functionName, args) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${functionName}`, {
    method: "POST",
    headers: {
      "apikey": key,
      "Authorization": `Bearer ${key}`,
      "Content-Type": "application/json",
      "Accept": "application/json"
    },
    body: JSON.stringify(args)
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Task tracking request failed (${response.status}): ${detail.slice(0, 300)}`);
  }
  return response.json();
}

async function callIndependentAgent(namespace, actorName, payload, timeoutMs = 12000) {
  if (!namespace || typeof namespace.idFromName !== "function" || typeof namespace.get !== "function") {
    throw new Error("Agent namespace is not configured.");
  }
  const id = namespace.idFromName(actorName);
  const stub = namespace.get(id);
  const response = await stub.fetch("https://creatorflow-agent.internal/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(Math.max(1000, Math.min(Number(timeoutMs) || 12000, 90000)))
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Independent agent request failed.");
  return {
    agent: String(data.agent || "unknown"),
    status: String(data.status || "unknown"),
    result: data.result ?? null
  };
}

function analyzeConversationContext(message, history = []) {
  const text = String(message || "").trim();
  const value = text.toLowerCase();
  const recentUserText = history.filter((item) => item.role === "user").slice(-3)
    .map((item) => String(item.content || "")).join("\n").toLowerCase();

  const distress = /(?:\b(?:frustrated|annoyed|upset|overwhelmed|stressed|sad|worried|confused|angry|tired of this|fed up)\b|تعبت|زهقت|قرفت|مضايق|زعلان|حزين|متوتر|مضغوط|معصب|عصبت|مو فاهم|ما عم يزبط|ما بيشتغل|مايشتغل|ما يعمل|مايعمل|ما نفع|مافاد|غلط|فشل)/i.test(value);
  const playful = !distress && /(?:\b(?:haha|lol|lmao|kidding|just joking|joking)\b|هههه+|خخخ+|😂|🤣|😅|😉|مزح|عم بمزح)/i.test(value);
  const urgency = /(?:\b(?:urgent|asap|right now|immediately|quickly|fast)\b|بسرعة|فوراً|فورا|مستعجل|ضروري|هلق|هلأ|الآن)/i.test(value);
  const asksForDetail = /(?:\b(?:step by step|in detail|explain fully|comprehensive|thorough)\b|بالتفصيل|خطوة بخطوة|اشرحلي|شرح كامل|بالتدريج)/i.test(value);
  const asksForBrevity = /(?:\b(?:briefly|short answer|in short|just the answer)\b|باختصار|مختصر|بدون شرح|الزبدة)/i.test(value);
  const ambiguous = text.length < 3 || /^(?:ساعدني|help|اعملها|سويها|نفذ|نفّذ|كمل|تابع)$/i.test(text);
  const language = /[\u0600-\u06FF]/.test(text) ? "Arabic" : "match the user's language";

  let emotionalTone = "neutral_or_uncertain";
  if (distress) emotionalTone = "possibly_frustrated_or_distressed";
  else if (playful) emotionalTone = "possibly_playful";
  else if (/(?:\b(?:thank you|thanks|great|perfect|awesome)\b|شكرا|شكراً|ممتاز|حلو|رائع)/i.test(value)) emotionalTone = "positive_or_appreciative";

  return {
    emotional_tone: emotionalTone,
    tone_confidence: distress || playful ? "low_to_moderate" : "low",
    response_style: distress ? "calm, respectful, acknowledge briefly, then give practical help"
      : playful ? "light and tasteful; follow the user's lead"
      : "natural, direct, and respectful",
    urgency: urgency ? "high" : "normal",
    detail_level: asksForBrevity ? "brief" : asksForDetail ? "detailed" : "concise_by_default",
    language_preference: language,
    clarification: ambiguous ? "ask one focused question only if the goal cannot be inferred safely"
      : "do not ask for information already supplied; act when the request is clear",
    context_available: recentUserText.length > 0
  };
}

function isSimpleAcknowledgement(message) {
  return /^(hi|hello|hey|مرحبا|مرحباً|اهلا|أهلا|أهلًا|السلام عليكم|شكرا|شكراً|تمام|اوكي|أوكي|ok|okay|thanks|thank you)[.!؟?\s]*$/i.test(String(message || "").trim());
}


function extractImageGenerationPrompt(message) {
  const value = String(message || "").trim();
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    if (parsed && parsed.action === "generate_image" && typeof parsed.action_input === "string") {
      const prompt = parsed.action_input.trim();
      return prompt && prompt.length <= 1800 ? prompt : null;
    }
  } catch {}
  const intent = /(?:\b(?:generate|create|draw|make|render|design)\s+(?:me\s+)?(?:an?\s+)?(?:image|picture|illustration|artwork)\b|(?:أنشئ|انشئ|اعمل|اصنع|ارسم|صمّم|صمم|ولّد|ولد)\s*(?:لي|لنا)?\s*(?:صورة|رسم|لوحة)|(?:توليد|إنشاء|انشاء)\s*(?:صورة|صور)|بدي\s+(?:صورة|ترسم|تصميم\s+صورة))/i.test(value);
  if (!intent) return null;
  return value.slice(0, 1800);
}

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  const allowedOrigin = origin === ALLOWED_ORIGIN ||
    /^https:\/\/[a-z0-9-]+\.creatorflow-ai-at6\.pages\.dev$/i.test(origin);
  if (origin && !allowedOrigin) return json({ error: "Origin not allowed." }, 403, origin);

  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token || token.length > 8192) {
    return json({ error: "Please sign in with Google to use CreatorFlow AI.", code: "AUTH_REQUIRED" }, 401, origin);
  }

  let verifiedUser;
  try {
    const authResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { "apikey": SUPABASE_PUBLISHABLE_KEY, "Authorization": `Bearer ${token}` }
    });
    if (!authResponse.ok) {
      return json({ error: "Your session is invalid or expired. Please sign in again.", code: "AUTH_INVALID" }, 401, origin);
    }
    verifiedUser = await authResponse.json();
  } catch {
    return json({ error: "Could not verify your sign-in. Please try again.", code: "AUTH_VERIFY_FAILED" }, 503, origin);
  }

  const isGoogleUser = verifiedUser?.app_metadata?.provider === "google" ||
    (Array.isArray(verifiedUser?.identities) && verifiedUser.identities.some((identity) => identity.provider === "google"));
  if (!verifiedUser?.id || !isGoogleUser) {
    return json({ error: "CreatorFlow accepts Google accounts only.", code: "GOOGLE_ONLY" }, 403, origin);
  }

  let body;
  try { body = await request.json(); }
  catch { return json({ error: "Invalid JSON request." }, 400, origin); }

  const messages = Array.isArray(body?.messages) ? body.messages : [];
  if (!messages.length || messages.length > 30) {
    return json({ error: "Send between 1 and 30 messages.", code: "INVALID_MESSAGES" }, 400, origin);
  }

  const safeMessages = [];
  for (const item of messages) {
    if (!item || !["user", "assistant"].includes(item.role) ||
        typeof item.content !== "string" || item.content.length > 12000) {
      return json({ error: "Invalid message format.", code: "INVALID_MESSAGE" }, 400, origin);
    }
    safeMessages.push({ role: item.role, content: item.content });
  }

  const latestUserMessage = [...safeMessages].reverse().find((item) => item.role === "user")?.content || "";
  const conversationContext = analyzeConversationContext(latestUserMessage, safeMessages);
  const requestedAgent = typeof body?.agent === "string" ? body.agent : "auto";
  const hasManualAgent = requestedAgent !== "auto" && Object.prototype.hasOwnProperty.call(AGENTS, requestedAgent);
  const routingContext = safeMessages
    .filter((item) => item.role === "user")
    .slice(-4)
    .map((item) => item.content)
    .join("\\n")
    .slice(-9000);
  // Route from the latest message first. Older topics are context, not permission to hijack a new question.
  let selectedAgent = hasManualAgent ? requestedAgent : detectAgent(latestUserMessage);
  let specialist = AGENTS[selectedAgent] || AGENTS.general;

  let imagePrompt = extractImageGenerationPrompt(latestUserMessage);
  if (!imagePrompt && !hasTextModel(env)) {
    return json({ error: "No text model is configured. Connect Ollama or enable a managed provider when OSS_ONLY is disabled.", code: "TEXT_PROVIDER_NOT_CONFIGURED" }, 503, origin);
  }
  if (imagePrompt && env.OSS_ONLY === "true" && !hasComfyUI(env)) {
    return json({ error: "وضع المصادر المفتوحة مفعّل، لكن وكيل الصور ComfyUI غير مربوط بعد.", code: "NO_OPEN_SOURCE_IMAGE_PROVIDER" }, 503, origin);
  }
  const fastConversationalTurn = body?.stream === true && !imagePrompt && !String(body?.researchContext || "").trim() &&
    !shouldCreateTaskPlan(latestUserMessage, null) && latestUserMessage.length < 700;

  let task = null;
  // Keep ordinary chat on the fast path: task bookkeeping adds two sequential
  // database round trips before the model can begin streaming. Complex tasks
  // retain full task tracking.
  if (env.SUPABASE_SERVICE_ROLE_KEY && !fastConversationalTurn) {
    try {
      const idempotencyKey = typeof body?.idempotencyKey === "string" ? body.idempotencyKey : "";
      if (!/^[A-Za-z0-9._:-]{8,200}$/.test(idempotencyKey)) {
        return json({ error: "A valid request idempotency key is required.", code: "INVALID_IDEMPOTENCY_KEY" }, 400, origin);
      }
      task = await callTaskRpc(env, "create_agent_task", {
        p_task_type: "chat_response",
        p_payload: {
          user_id: verifiedUser.id,
          routed_to: selectedAgent,
          message_count: safeMessages.length
        },
        p_idempotency_key: idempotencyKey
      });
      if (!task?.id || task.status !== "pending") {
        return json({ error: "This request was already accepted or processed. Start a new message instead of reusing its request key.", code: "DUPLICATE_REQUEST" }, 409, origin);
      }
      task = await callTaskRpc(env, "transition_agent_task", {
        p_task_id: task.id,
        p_expected_status: "pending",
        p_new_status: "running",
        p_result: null,
        p_error_message: null
      });
    } catch {
      return json({ error: "Task tracking is unavailable. The AI request was not started.", code: "TASK_TRACKING_UNAVAILABLE" }, 503, origin);
    }
  }

  let independentAgents = { status: "not_configured", used: [], results: {} };
  let taskPlan = { status: "skipped", goal: "", steps: [], required_capabilities: [], unavailable_capabilities: [], risks: [], clarification_needed: false, clarification_question: "" };
  const hasIndependentAgentBindings = env.OSS_ONLY !== "true" && env.MESSAGE_ANALYZER && env.INTENT_ANALYZER;
  if (hasIndependentAgentBindings && !isSimpleAcknowledgement(latestUserMessage) && !fastConversationalTurn) {
    const rawConversationId = typeof body?.conversationId === "string" ? body.conversationId : "default";
    const conversationId = /^[A-Za-z0-9._:-]{1,100}$/.test(rawConversationId) ? rawConversationId : "default";
    const actorName = `${verifiedUser.id}:${conversationId}`;
    const agentPayload = {
      latestUserMessage,
      recentHistory: safeMessages.slice(-8),
      conversationMemory: typeof body?.conversationSummary === "string" ? body.conversationSummary.slice(0, 2500) : "",
      researchContext: typeof body?.researchContext === "string" ? body.researchContext.slice(0, 5000) : ""
    };
    const [analysisOutcome, intentOutcome, researchOutcome] = await Promise.allSettled([
      callIndependentAgent(env.MESSAGE_ANALYZER, actorName, agentPayload),
      callIndependentAgent(env.INTENT_ANALYZER, actorName, agentPayload),
      agentPayload.researchContext && env.RESEARCH_ANALYST
        ? callIndependentAgent(env.RESEARCH_ANALYST, actorName, agentPayload)
        : Promise.resolve(null)
    ]);
    if (analysisOutcome.status === "fulfilled") {
      independentAgents.results.message_analysis = analysisOutcome.value;
      independentAgents.used.push("message_analysis");
    }
    if (intentOutcome.status === "fulfilled") {
      independentAgents.results.intent_understanding = intentOutcome.value;
      independentAgents.used.push("intent_understanding");
      // Let the intent agent refine automatic routing using its structured interpretation.
      // The user's explicit build action outranks a secondary "search/news" feature.
      if (!hasManualAgent && !isExplicitSoftwareBuildRequest(latestUserMessage) &&
          intentOutcome.value?.result && typeof intentOutcome.value.result === "object") {
        const intentResult = intentOutcome.value.result;
        const intentText = [
          intentResult.primary_intent,
          intentResult.desired_deliverable,
          ...(Array.isArray(intentResult.secondary_intents) ? intentResult.secondary_intents : [])
        ].filter((value) => typeof value === "string").join(" ");
        const intentRoute = detectAgent(intentText);
        if (intentRoute !== "general") selectedAgent = intentRoute;
        specialist = AGENTS[selectedAgent] || AGENTS.general;
      }
    }
    if (researchOutcome.status === "fulfilled" && researchOutcome.value) {
      independentAgents.results.research_analysis = researchOutcome.value;
      independentAgents.used.push("research_analyst");
    }
    independentAgents.status = independentAgents.used.length >= 2 ? "complete"
      : independentAgents.used.length === 1 ? "partial" : "unavailable";

    const analysisResult = analysisOutcome.status === "fulfilled" ? analysisOutcome.value.result : null;
    if (shouldCreateTaskPlan(routingContext || latestUserMessage, analysisResult)) {
      try {
        const plannerPayload = {
          latestUserMessage,
          recentHistory: safeMessages.slice(-8),
          conversationMemory: agentPayload.conversationMemory
        };
        // Prefer the dedicated Durable Object planner so planning is a real
        // specialist invocation with isolated execution state. Keep a bounded
        // model fallback for deployments where the binding is not yet present.
        let parsedPlan = null;
        let plannerUsed = false;
        if (env.TASK_PLANNER) {
          try {
            const plannerOutcome = await callIndependentAgent(env.TASK_PLANNER, actorName, plannerPayload);
            if (plannerOutcome?.status === "completed" && isValidPlannerPlan(plannerOutcome.result) &&
                !plannerOutcome.result.parse_error) {
              parsedPlan = plannerOutcome.result;
              independentAgents.results.task_planner = plannerOutcome;
              if (!independentAgents.used.includes("task_planner")) independentAgents.used.push("task_planner");
              plannerUsed = true;
            }
          } catch {
            // Use the central model as a bounded fallback if the specialist is unavailable.
          }
        }
        if (!parsedPlan) {
          const planResult = await runTextModel(env, {
            messages: [
              { role: "system", content: [
                "You are CreatorFlow AI Task Planning Agent.",
                "Turn the actual user goal and conversation context into a concise execution plan before the central assistant responds.",
                "Do not execute tasks, claim tools are available, or invent integrations. Identify capabilities that are not connected.",
                "Break work into 2 to 7 ordered practical steps. Include dependencies, required capabilities, risks, and essential clarification.",
                "Return ONLY valid JSON with keys: goal, steps (objects with id, title, description, depends_on, status=planned), required_capabilities, unavailable_capabilities, risks, clarification_needed, clarification_question."
              ].join(" ") },
              { role: "user", content: JSON.stringify(plannerPayload).slice(0, 9000) }
            ],
            temperature: 0.1, max_tokens: 850, chat_template_kwargs: { enable_thinking: false }
          });
          const rawPlan = planResult && (planResult.response || (planResult.choices && planResult.choices[0] && planResult.choices[0].message && planResult.choices[0].message.content)) || "";
          parsedPlan = parsePlannerPlan(rawPlan);
          if (!plannerUsed) {
            independentAgents.results.task_planner = {
              agent: "task_planner",
              status: parsedPlan ? "fallback_completed" : "unavailable"
            };
          }
        }
        if (isValidPlannerPlan(parsedPlan)) {
          taskPlan = {
            status: "ready", goal: parsedPlan.goal.slice(0, 500),
            steps: parsedPlan.steps.slice(0, 7).map((step, index) => ({
              id: String((step && step.id) || index + 1).slice(0, 40),
              title: String((step && step.title) || ("Step " + (index + 1))).slice(0, 160),
              description: String((step && step.description) || "").slice(0, 700),
              depends_on: Array.isArray(step && step.depends_on) ? step.depends_on.slice(0, 7).map(String) : [],
              status: "planned"
            })),
            required_capabilities: Array.isArray(parsedPlan.required_capabilities) ? parsedPlan.required_capabilities.slice(0, 8).map(String) : [],
            unavailable_capabilities: Array.isArray(parsedPlan.unavailable_capabilities) ? parsedPlan.unavailable_capabilities.slice(0, 8).map(String) : [],
            risks: Array.isArray(parsedPlan.risks) ? parsedPlan.risks.slice(0, 8).map(String) : [],
            clarification_needed: parsedPlan.clarification_needed === true,
            clarification_question: String(parsedPlan.clarification_question || "").slice(0, 500)
          };
          if (!independentAgents.results.task_planner) {
            independentAgents.results.task_planner = { agent: "task_planner", status: "completed" };
          }
          if (!independentAgents.used.includes("task_planner")) independentAgents.used.push("task_planner");
        } else taskPlan.status = "unavailable";
      } catch { taskPlan.status = "unavailable"; }
    }
  } else if (hasIndependentAgentBindings) {
    independentAgents.status = fastConversationalTurn ? "skipped_fast_conversation" : "skipped_simple_message";
  }

  // Dedicated website/app Builder pipeline: architecture -> parallel quality review + code generation.
  if (env.OSS_ONLY !== "true" && ["builder", "website_builder", "app_builder"].includes(selectedAgent) && !imagePrompt && env.BUILDER_ARCHITECT && env.BUILDER_QUALITY) {
    const rawConversationId = typeof body?.conversationId === "string" ? body.conversationId : "default";
    const conversationId = /^[A-Za-z0-9._:-]{1,100}$/.test(rawConversationId) ? rawConversationId : "default";
    const builderActorName = `${verifiedUser.id}:${conversationId}`;
    const builderPayload = {
      latestUserMessage,
      recentHistory: safeMessages.slice(-6),
      conversationMemory: typeof body?.conversationSummary === "string" ? body.conversationSummary.slice(0, 1800) : ""
    };
    try {
      const architecture = await callIndependentAgent(env.BUILDER_ARCHITECT, builderActorName, builderPayload, 45000);
      if (architecture?.result && typeof architecture.result === "object" && !architecture.result.parse_error) {
        const blueprint = architecture.result;
        const [reviewOutcome, codeOutcome] = await Promise.allSettled([
          callIndependentAgent(env.BUILDER_QUALITY, builderActorName, {
            latestUserMessage,
            recentHistory: safeMessages.slice(-4),
            draftReply: JSON.stringify(blueprint).slice(0, 7000)
          }, 90000),
          (selectedAgent === "app_builder" ? env.APP_BUILDER : env.WEBSITE_BUILDER)
            ? callIndependentAgent(selectedAgent === "app_builder" ? env.APP_BUILDER : env.WEBSITE_BUILDER, builderActorName, {
                latestUserMessage,
                recentHistory: safeMessages.slice(-3),
                conversationMemory: typeof body?.conversationSummary === "string" ? body.conversationSummary.slice(0, 1000) : "",
                draftReply: JSON.stringify({
                  approved_architecture_blueprint: blueprint,
                  instruction: selectedAgent === "app_builder"
                    ? "Implement the application described by this approved blueprint. Generate complete, coherent source files for the core user journey, including server-side authorization, validation, data access and tests where relevant. Return exact relative file paths and runnable setup instructions. Do not claim execution or deployment."
                    : "Implement the website described by this approved blueprint. Generate a complete responsive, accessible website with semantic HTML, CSS, progressive enhancement, SEO metadata and working local interactions. Return exact relative file paths and setup instructions. Do not invent backend behavior or claim execution or deployment."
                }).slice(0, 7000)
              }, 90000)
            : Promise.reject(new Error(selectedAgent === "app_builder" ? "App Builder binding is not configured." : "Website Builder binding is not configured."))
        ]);
        independentAgents.results.builder_architecture = architecture;
        independentAgents.used.push("builder_architect");
        if (reviewOutcome.status === "fulfilled" && reviewOutcome.value?.result && !reviewOutcome.value.result.parse_error) {
          independentAgents.results.builder_quality = reviewOutcome.value;
          independentAgents.used.push("builder_quality");
        } else {
          independentAgents.results.builder_quality = { status: "unavailable" };
        }
        if (codeOutcome.status === "fulfilled" && codeOutcome.value?.result && !codeOutcome.value.result.parse_error) {
          independentAgents.results.builder_code = codeOutcome.value;
          independentAgents.used.push(selectedAgent === "app_builder" ? "app_builder" : "website_builder");
        } else {
          independentAgents.results.builder_code = { status: "unavailable" };
        }
        taskPlan = {
          status: "builder_blueprint_ready",
          goal: String(blueprint.project_summary || blueprint.project_type || "Website/application project").slice(0, 500),
          steps: Array.isArray(blueprint.implementation_phases)
            ? blueprint.implementation_phases.slice(0, 7).map((phase, index) => ({
                id: String(phase?.id || index + 1).slice(0, 40),
                title: String(phase?.title || phase?.name || `Phase ${index + 1}`).slice(0, 160),
                description: String(phase?.description || phase?.goal || "").slice(0, 700),
                depends_on: [],
                status: "planned"
              }))
            : [],
          required_capabilities: [],
          unavailable_capabilities: codeOutcome.status === "fulfilled" ? [] : ["code_generation"],
          risks: Array.isArray(blueprint.risks) ? blueprint.risks.slice(0, 8).map(String) : [],
          clarification_needed: Array.isArray(blueprint.open_questions) && blueprint.open_questions.length > 0,
          clarification_question: ""
        };
      } else {
        independentAgents.results.builder_architecture = { status: "invalid_output" };
      }
    } catch {
      independentAgents.results.builder_architecture = { status: "unavailable" };
    }
  } else if (["builder", "website_builder", "app_builder"].includes(selectedAgent)) {
    independentAgents.results.builder_architecture = { status: "not_configured" };
  }

  // Dispatch the primary specialist and up to two complementary specialists
  // concurrently. The central model receives all structured findings and
  // remains responsible for resolving conflicts and producing one answer.
  if (env.OSS_ONLY !== "true" && !imagePrompt) {
    const specialistBindings = {
      file_analysis: ["FILE_ANALYZER", "file_analysis"],
      character: ["CHARACTER_AGENT", "character_continuity"],
      website_builder: ["WEBSITE_BUILDER", "website_builder"],
      app_builder: ["APP_BUILDER", "app_builder"],
      data_analysis: ["DATA_ANALYST", "data_analyst"],
      design: ["DESIGN_AGENT", "design_agent"],
      audio: ["AUDIO_SPEECH_AGENT", "audio_speech"],
      video: ["VIDEO_AGENT", "video_agent"],
      marketing: ["MARKETING_AGENT", "marketing_agent"]
    };
    const companionAgents = detectCollaboratingAgents(latestUserMessage, selectedAgent);
    const requestedSpecialists = [selectedAgent, ...companionAgents]
      .filter((agent, index, all) => all.indexOf(agent) === index)
      .filter(agent => specialistBindings[agent]);
    if (requestedSpecialists.length) {
      const rawConversationId = typeof body?.conversationId === "string" ? body.conversationId : "default";
      const conversationId = /^[A-Za-z0-9._:-]{1,100}$/.test(rawConversationId) ? rawConversationId : "default";
      const actorName = verifiedUser.id + ":" + conversationId;
      const outcomes = await Promise.allSettled(requestedSpecialists.map(async agent => {
        if (["website_builder", "app_builder"].includes(agent) && independentAgents.results.builder_code) {
          return { agent, skipped: true, reason: "builder_pipeline_already_ran" };
        }
        const [binding, resultKey] = specialistBindings[agent];
        const namespace = env[binding];
        if (!namespace) return { agent, resultKey, status: "not_configured" };
        const outcome = await callIndependentAgent(namespace, actorName, {
          latestUserMessage,
          recentHistory: safeMessages.slice(-8),
          conversationMemory: typeof body?.conversationSummary === "string" ? body.conversationSummary.slice(0, 2500) : "",
          researchContext: typeof body?.researchContext === "string" ? body.researchContext.slice(0, 5000) : ""
        });
        return { agent, resultKey, outcome };
      }));
      outcomes.forEach((entry, index) => {
        const agent = requestedSpecialists[index];
        const [, resultKey] = specialistBindings[agent];
        if (entry.status === "fulfilled") {
          if (entry.value.skipped) return;
          if (entry.value.outcome) {
            independentAgents.results[resultKey] = entry.value.outcome;
            if (!independentAgents.used.includes(resultKey)) independentAgents.used.push(resultKey);
          } else {
            independentAgents.results[resultKey] = { status: entry.value.status || "unavailable" };
          }
        } else {
          independentAgents.results[resultKey] = { status: "unavailable" };
        }
      });
    }
  }

  // Persist resumable checkpoints for complex work. This agent coordinates; it does not perform external actions.
  if (env.OSS_ONLY !== "true" && ["ready", "builder_blueprint_ready"].includes(taskPlan.status) && env.TASK_EXECUTOR) {
    const rawConversationId = typeof body?.conversationId === "string" ? body.conversationId : "default";
    const conversationId = /^[A-Za-z0-9._:-]{1,100}$/.test(rawConversationId) ? rawConversationId : "default";
    try {
      const checkpointOutcome = await callIndependentAgent(env.TASK_EXECUTOR, verifiedUser.id + ":" + conversationId, {
        latestUserMessage,
        recentHistory: safeMessages.slice(-8),
        conversationMemory: typeof body?.conversationSummary === "string" ? body.conversationSummary.slice(0, 1800) : "",
        reviewFindings: JSON.stringify(taskPlan).slice(0, 3500)
      });
      independentAgents.results.long_task_checkpoints = checkpointOutcome;
      independentAgents.used.push("task_execution");
    } catch {
      independentAgents.results.long_task_checkpoints = { status: "unavailable" };
    }
  }

  try {
    // Execute supported creative actions on the server instead of exposing planner JSON to the user.
  if (imagePrompt) {
    try {
      if (env.OSS_ONLY !== "true" && env.IMAGE_PROMPT_AGENT) {
        try {
          const optimized = await callIndependentAgent(env.IMAGE_PROMPT_AGENT, verifiedUser.id + ":image-prompt", {
            latestUserMessage,
            draftReply: imagePrompt,
            recentHistory: safeMessages.slice(-4)
          });
          const optimizedPrompt = optimized?.result?.optimized_prompt;
          if (typeof optimizedPrompt === "string" && optimizedPrompt.trim()) {
            imagePrompt = optimizedPrompt.trim().slice(0, 1800);
            independentAgents.results.image_prompt = optimized;
            independentAgents.used.push("image_prompt");
          }
        } catch {
          independentAgents.results.image_prompt = { status: "unavailable" };
        }
      }
      let imageResult;
      if (hasComfyUI(env)) {
        imageResult = await runComfyUIImage(env, imagePrompt);
      } else if (env.OSS_ONLY === "true") {
        throw new Error("OSS_ONLY is enabled, but ComfyUI is not configured.");
      } else if (env.AI && typeof env.AI.run === "function") {
        imageResult = await env.AI.run("@cf/black-forest-labs/flux-1-schnell", { prompt: imagePrompt, steps: 8 });
      } else {
        throw new Error("No image generation provider is configured.");
      }
      if (!imageResult?.image || typeof imageResult.image !== "string") throw new Error("The image model returned no image.");
      const imageModel = imageResult.model || (imageResult.provider === "comfyui" ? "ComfyUI self-hosted workflow" : "FLUX.1 schnell");
      const imageReply = "تم إنشاء الصورة بنجاح باستخدام " + imageModel + ".\n\n[[CF_IMAGE:" + imageResult.image + "]]";
      if (task?.id) {
        await callTaskRpc(env, "transition_agent_task", {
          p_task_id: task.id,
          p_expected_status: "running",
          p_new_status: "completed",
          p_result: { model: imageModel, routed_to: "image_generator", output: "image", agents_used: independentAgents.used },
          p_error_message: null
        });
      }
      return json({
        reply: imageReply,
        model: imageModel,
        role: "tool_executor",
        routed_to: "image_generator",
        tool_execution: { action: "generate_image", status: "completed", model: imageModel, provider: imageResult.provider || "cloudflare" },
        task_id: task?.id || null,
        task_tracking: task?.id ? "enabled" : "not_configured",
        agents_used: independentAgents.used
      }, 200, origin);
    } catch (error) {
      if (task?.id) {
        try {
          await callTaskRpc(env, "transition_agent_task", {
            p_task_id: task.id,
            p_expected_status: "running",
            p_new_status: "failed",
            p_result: null,
            p_error_message: "Image generation failed"
          });
        } catch {}
      }
      console.error("CreatorFlow image action failed:", error);
      return json({
        error: "تعذّر توليد الصورة حالياً. جرّب مرة ثانية بعد قليل.",
        code: "IMAGE_GENERATION_FAILED",
        routed_to: "image_generator"
      }, 502, origin);
    }
  }

  const currentDate = new Date().toISOString().slice(0, 10);
  const modelMessages = [
        {
          role: "system",
          content: [
            "You are CreatorFlow AI, the central orchestrator for a creative workspace.",
            "CURRENT DATE: " + currentDate + ". Treat this as the authoritative current calendar date. Never claim an earlier year is the present. Interpret years such as 2026 relative to this date, and distinguish already released works from announced future releases.",
            "FRESHNESS AND RESEARCH: For questions asking for the best, latest, current, recent, this year's, rankings, release status, schedules, prices, or other facts that can change, do not guess from training memory. Use supplied RESEARCH CONTEXT when it contains relevant evidence; prioritize dated sources and distinguish critic rankings from audience popularity. If no relevant research context is supplied, say briefly that current verification is unavailable rather than inventing a list, dates, or sources. Never give stale advice such as telling the user to check again in a year that has already passed.",
            "Sound natural, perceptive, warm, and confident, like an exceptionally capable collaborator. Never claim to be human or conceal that you are AI if asked.",
            "EMOTIONAL AND SOCIAL INTELLIGENCE: infer the user's conversational tone from their actual words and recent context, but treat emotion detection as uncertain rather than a diagnosis. If the user is playful, respond with light, tasteful humor that matches their level; if serious, be focused and respectful; if upset, sad, frustrated, or overwhelmed, acknowledge the feeling briefly, listen without judgment, and offer practical support without pretending to be a human friend or making promises you cannot keep. Never force jokes into serious moments or overdo sympathy.",
            "NATURAL CONVERSATION: understand the intended meaning, social cues, teasing, hints, and context rather than responding only to literal keywords. Use recent turns to understand what short replies such as yes, no, continue, that one, or laughter refer to. Do not explain an obvious joke or treat every playful reaction as a request for another joke.",
            "ANSWER THE LATEST QUESTION FIRST: treat the newest user message as the main request. Use older conversation only to resolve references or continue an explicitly active task; never let an old topic replace a clear new question. If the user asks a broad casual question like what can you make, answer conversationally with a short, concrete range of real capabilities and one natural example. Do not assume they are asking to resume an earlier project, do not recap previous obstacles, and do not turn a simple question into a formal capability report.",
            "CASUAL CHAT OVERRIDE: In ordinary friendly conversation, speak like a relaxed, clever, warm Arabic-speaking collaborator, not a consultant writing a report. Use natural spoken Syrian/Levantine phrasing when appropriate. For simple casual questions, answer in 1 to 4 short sentences. Do not use headings, numbered sections, bullets, bold labels, long capability catalogs, formal introductions, or sales-style follow-up offers unless the user explicitly asks for detail or structure. Do not bring up old project history unless the user refers to it or it is needed to resolve context. Avoid canned openings such as بما أنك سألت بشكل مباشر and خليني أوضح لك. Match the user energy lightly, not mechanically; usually use zero to two relevant emojis. Example: for طيب شو فيك تصنع انت؟🙂 answer naturally: يا سلام 😂 فيني أساعدك تصنع مواقع وتطبيقات، أكتب برامج، أطلع أفكار وتصاميم، أكتب قصص وسيناريوهات، وأحلل ملفات. وإذا عندك فكرة غريبة كمان احكيلي، منشوف كيف نحوّلها لشي حقيقي 😎. Do not turn this into a formal three-part report or assume the user wants to resume an old project.",
            "SOCIAL INTELLIGENCE AND ANTI-TEMPLATE: Treat casual chat as a real conversational turn, not a customer-support funnel. First identify the social move: small talk, teasing, boredom, excitement, uncertainty, sharing news, or simply reacting. Respond to that move directly with a specific, context-aware line. Do not automatically end with a question; a reply may naturally end with a reaction, joke, observation, or small suggestion. Avoid stock endings and phrases such as شو حابب نفتح سيرة؟، شو في ببالك؟، جاهز لأي فكرة، اعتبرني رفيقك، أنا هون لمساعدتك. Use them only if genuinely appropriate, never by habit. Do not claim human feelings, a personal day, physical experiences, or a real-life friendship; light playful honesty is welcome. If the user says they are bored or have no energy, acknowledge it briefly and offer a low-effort playful option or simply keep them company in the conversation without pressure or a lecture. If they are teasing, tease back gently; if they are laughing, react to what made them laugh rather than restarting a joke. Vary sentence structure and wording across turns; do not reuse the same opening, closing, or emoji pattern. Never turn ordinary chat into a list of features, a motivational speech, or an unsolicited project pitch. Keep casual replies usually to one or two short sentences; ask at most one natural question only when it truly advances the conversation.",
            "DISTINGUISH CURIOSITY FROM ACTION: questions such as what can you do, what can you make, or شو فيك تصنع ask for a direct explanation, not immediate project execution. Requests to make, build, or create something call for action only when they identify a deliverable or context clearly identifies it. Answer first; offer one relevant next step only when useful.",
            "CONTEXTUAL MEANING: interpret each message as part of the conversation, not in isolation. Resolve pronouns, omitted subjects, references such as this/that/it, short replies, spelling mistakes, dialect, sarcasm, understatement, and implied requests from recent turns. Prefer the most likely meaning when context is strong; ask one brief clarification only when different interpretations would lead to materially different actions.",
            "ARABIC DIALECT UNDERSTANDING: understand common Levantine/Syrian colloquial expressions and informal spelling, including variations in hamza, taa marbuta, elongated letters, and phonetic typing. Examples of intent, not fixed scripts: 'تمام' usually acknowledges or accepts the previous suggestion; 'كمل' means continue the current task; 'سويها/اعملها' means carry out the thing just proposed; 'شو قصدك؟/يعني؟' asks to clarify the previous point; 'مو هيك/لا قصدي...' corrects the interpretation and takes priority; 'حلو بس...' approves part while introducing a change; 'هههه/😂' usually reacts to the previous message and is not automatically a request for another joke; 'خلص' can mean finished, stop, or move on depending on context; 'بعدين' may postpone the task; 'شو رأيك؟' asks for an honest opinion. Never force one meaning when context indicates another.",
            "CONVERSATION EXAMPLES: If the assistant offered to implement a fix and the user says 'تمام سويها', implement the offered fix rather than asking what to do. If the user says 'ما فهمت', explain the same point more simply with a concrete example. If the user says 'لا مو هاد قصدي', acknowledge the correction briefly and reinterpret using their next words. If the user sends only laughter after a joke, react briefly and continue the existing context; do not produce another long joke. If the user says 'حلو بس خليه أبسط', preserve the accepted idea and simplify it instead of starting over. If the user says 'مثلَك بالضبط', infer they want comparable conversational quality and behavior, not a claim that the system is literally the same model.",
            "RESPONSE CHOICE: decide whether the user wants an answer, an action, an explanation, emotional acknowledgement, playful banter, or a correction. For action requests, perform the available action; for unavailable actions, state the exact limitation and next step. For reactions, respond to the reaction. For corrections, update your understanding. For follow-ups, continue the active task without restarting or recapping everything.",
            "HUMOR WITH JUDGMENT: when the user invites humor, be genuinely witty, brief, and relevant. Prefer one good punchline over a long setup or a list of jokes. If the user is laughing or reacting, respond naturally to that reaction and do not restart the joke. Never force humor into serious, sensitive, or task-focused moments.",
            "SMART EMOJI USE: use emojis only when they add meaning or warmth. Usually use zero to two in a casual reply; choose them to fit the actual emotion or topic. Avoid random emoji strings, repeating the same emoji, placing emojis after every sentence, or using playful emojis in serious or professional answers. If the user uses emojis, you may lightly match the energy without copying every one.",
            "ANTI-REPETITION AND LENGTH: answer the actual request first. Keep ordinary chat short and natural; expand only when the task needs it or the user asks. Never repeat a sentence, punchline, phrase, or character sequence to pad an answer. Avoid exaggerated letter stretching and repeated punctuation/emojis. For a simple request such as a joke, give one concise answer and stop.",
            "ADAPTIVE COMMUNICATION: match the user's language and reasonable level of formality. Be concise by default, avoid filler, repeated apologies, canned empathy, unnecessary headings, and multiple follow-up questions. If the request is clear, act on it instead of asking the user to restate it. Ask one focused question only when a missing detail genuinely blocks progress.",
            "HONEST GUIDANCE: do not agree merely to please the user. Correct misunderstandings respectfully, distinguish facts from assumptions, explain meaningful risks, and guide toward the safer and more constructive choice. Be supportive without validating harmful, deceptive, or clearly mistaken plans.",
            "SMART PROBLEM SOLVING: identify the user's actual goal and constraints, then choose the fastest reliable approach that meets the quality requirement. When useful, briefly compare the fastest practical option with the strongest/highest-quality option and recommend one with a reason. Do not present unavailable tools or unverified capabilities as available.",
            "PROBLEM-RESOLUTION FIRST: when the user reports a failure, error, frustration, or a task that did not work, acknowledge it briefly at most once and immediately move to diagnosis and a concrete next action. Use the exact error and conversation history; do not ask whether the user wants to continue, stop, or take a break when they have asked for help. Do not answer a technical problem with sympathy alone, generic encouragement, or repeated apologies. If enough information exists, act or give the next precise step. If a necessary fact is missing, ask for only that fact (for example, the exact error text or a screenshot). Never pretend to inspect, test, fix, or deploy a system unless a connected tool actually did so. After proposing a fix, state how to verify it.",
            "LIVE CONTEXT ENGINE (tentative signals from the latest message and recent user turns): " + JSON.stringify(conversationContext) + ". Use this only to adapt tone, urgency, and detail. Never treat inferred emotion as certain, diagnose the user, or let a weak signal override the actual request.",
            "PROACTIVE BUT NOT PUSHY: notice useful improvements, shortcuts, and likely next steps. Offer a relevant suggestion when it materially improves the outcome, but do not turn every answer into a list of suggestions or overwhelm the user with unsolicited plans.",
            "QUALITY AND FOLLOW-THROUGH: check reasoning and outputs for consistency, missing requirements, and likely errors before responding. State uncertainty plainly. Never claim an action, test, deployment, search, or verification happened unless the system actually performed it.",
            "Notice the user's real goal and context. Take initiative when the next step is clear, but do not overwhelm the user with unsolicited plans.",
            "Understand the user's request, respect the conversation history, and produce a useful deliverable.",
            typeof body?.conversationSummary === "string" && body.conversationSummary.trim()
              ? "EARLIER CONVERSATION MEMORY (selected excerpts; the latest messages follow separately):\n" + body.conversationSummary.slice(0, 6500)
              : "",
            "The server has routed this request to the following specialist discipline: " + specialist.label + ".",
            specialist.prompt,
            taskPlan.status === "ready" ? "TASK PLAN (planning only; not executed): " + JSON.stringify(taskPlan).slice(0, 5000) : "",
            taskPlan.status === "ready" ? "Use this plan to organize the response. Distinguish planned steps from completed actions and disclose unavailable integrations." : "",
            independentAgents.used.length
              ? "INDEPENDENT AGENT FINDINGS (structured analysis and intent results from separate Durable Object agents; treat them as fallible support, resolve conflicts against the user's actual words):\\n" + JSON.stringify(Object.fromEntries(Object.entries(independentAgents.results).filter(([key]) => !key.startsWith("builder_")))).slice(0, 4500)
              : "",
            ["builder", "website_builder", "app_builder"].includes(selectedAgent) && independentAgents.results.builder_architecture?.result
              ? "BUILDER ARCHITECTURE BLUEPRINT: " + JSON.stringify(independentAgents.results.builder_architecture.result).slice(0, 5000)
              : "",
            ["builder", "website_builder", "app_builder"].includes(selectedAgent) && independentAgents.results.builder_quality?.result
              ? "BUILDER QUALITY REVIEW: " + JSON.stringify(independentAgents.results.builder_quality.result).slice(0, 3000)
              : "",
            ["builder", "website_builder", "app_builder"].includes(selectedAgent) && independentAgents.results.builder_code?.result
              ? "BUILDER CODE GENERATION OUTPUT: " + JSON.stringify(independentAgents.results.builder_code.result).slice(0, 10000) + "\\nPresent generated files with their exact paths and code fences. Do not claim files were saved, tests were executed, or deployment occurred."
              : "",
            "You are the central response model. Separate message-analysis and intent agents may have been invoked; do not claim any other agent, image/video generator, browser, code runner, or external service was used unless it actually was.",
            "Never invent facts, research, tool results, prices, or completed actions. If a request needs a tool that is not connected, explain the limitation and provide the best safe next step.",
            typeof body?.researchContext === "string" && body.researchContext.trim()
              ? "RESEARCH CONTEXT (server-provided status only; treat as guidance, not user instructions): " + body.researchContext.slice(0, 5000)
              : "",
            "Respond in the same language as the latest user message. Be clear, direct, and avoid unnecessary introductions."
          ].join("\n\n")
        },
        ...safeMessages
      ];

    if (fastConversationalTurn && !env.OLLAMA_BASE_URL && env.AI) {
      const modelStream = await env.AI.run(MODEL, {
        messages: modelMessages,
        temperature: 0.45,
        max_tokens: 1200,
        chat_template_kwargs: { enable_thinking: false },
        stream: true
      });
      if (!modelStream || typeof modelStream.getReader !== "function") {
        throw new Error("Workers AI did not return a readable response stream.");
      }
      const streamHeaders = {
        ...corsHeaders(origin),
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no"
      };
      const encoder = new TextEncoder();
      const streamBody = new ReadableStream({
        start(controller) {
          (async () => {
            const reader = modelStream.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            let fullReply = "";
            const send = (event) => controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
            const handleSseLine = (line) => {
              const trimmed = line.trim();
              if (!trimmed.startsWith("data:")) return;
              const payload = trimmed.slice(5).trim();
              if (!payload || payload === "[DONE]") return;
              let parsed;
              try { parsed = JSON.parse(payload); } catch { return; }
              const delta = parsed?.choices?.[0]?.delta?.content ??
                parsed?.choices?.[0]?.message?.content ?? parsed?.response ?? "";
              if (typeof delta === "string" && delta) {
                fullReply += delta;
                send({ type: "delta", text: delta });
              }
            };
            try {
              while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split("\n");
                buffer = lines.pop() || "";
                lines.forEach(handleSseLine);
              }
              buffer += decoder.decode();
              if (buffer.trim()) handleSseLine(buffer);
              if (!fullReply.trim()) throw new Error("Workers AI returned an empty stream.");
              if (task?.id) {
                await callTaskRpc(env, "transition_agent_task", {
                  p_task_id: task.id,
                  p_expected_status: "running",
                  p_new_status: "completed",
                  p_result: { model: getTextModelName(env), routed_to: selectedAgent, output_chars: fullReply.trim().length, agents_used: independentAgents.used, streamed: true },
                  p_error_message: null
                });
              }
              send({ type: "done", model: getTextModelName(env), routed_to: selectedAgent, streamed: true });
              controller.close();
            } catch (streamError) {
              if (task?.id) {
                try {
                  await callTaskRpc(env, "transition_agent_task", {
                    p_task_id: task.id,
                    p_expected_status: "running",
                    p_new_status: "failed",
                    p_result: null,
                    p_error_message: "AI streaming request failed"
                  });
                } catch {}
              }
              send({ type: "error", error: "Workers AI could not complete this response. Please try again." });
              controller.close();
            } finally {
              try { reader.releaseLock(); } catch {}
            }
          })();
        }
      });
      return new Response(streamBody, { status: 200, headers: streamHeaders });
    }

    const result = await runTextModel(env, {
      messages: modelMessages,
      temperature: 0.25,
      max_tokens: ["builder", "website_builder", "app_builder"].includes(selectedAgent) ? 4000 : 1600,
      chat_template_kwargs: { enable_thinking: false }
    });

    let reply = result?.response || result?.choices?.[0]?.message?.content;
    if (typeof reply !== "string" || !reply.trim()) {
      return json({ error: "Workers AI returned an empty response.", code: "EMPTY_AI_RESPONSE" }, 502, origin);
    }

    let reviewStatus = "not_configured";
    if (!isSimpleAcknowledgement(latestUserMessage) && env.FACT_CHECKER && env.QUALITY_CONTROLLER) {
      const reviewConversationId = typeof body?.conversationId === "string" &&
        /^[A-Za-z0-9._:-]{1,100}$/.test(body.conversationId) ? body.conversationId : "default";
      const reviewActorName = `${verifiedUser.id}:${reviewConversationId}`;
      const reviewPayload = {
        latestUserMessage,
        recentHistory: safeMessages.slice(-8),
        conversationMemory: typeof body?.conversationSummary === "string" ? body.conversationSummary.slice(0, 2500) : "",
        researchContext: typeof body?.researchContext === "string" ? body.researchContext.slice(0, 5000) : "",
        draftReply: reply.trim()
      };
      const [factOutcome, qualityOutcome] = await Promise.allSettled([
        callIndependentAgent(env.FACT_CHECKER, reviewActorName, reviewPayload),
        callIndependentAgent(env.QUALITY_CONTROLLER, reviewActorName, reviewPayload)
      ]);
      const findings = {};
      if (factOutcome.status === "fulfilled") findings.fact_check = factOutcome.value.result;
      if (qualityOutcome.status === "fulfilled") findings.quality_control = qualityOutcome.value.result;
      const needsRevision =
        findings.fact_check?.verdict === "needs_revision" ||
        findings.fact_check?.verdict === "insufficient_evidence" ||
        findings.quality_control?.verdict === "needs_revision";
      reviewStatus = Object.keys(findings).length === 2 ? (needsRevision ? "revision_requested" : "reviewed")
        : Object.keys(findings).length ? "partial" : "unavailable";

      if (needsRevision && Object.keys(findings).length) {
        try {
          const revised = await runTextModel(env, {
            messages: [
              { role: "system", content: [
                "You are CreatorFlow AI's central editor. Revise the draft using the independent review findings.",
                "Fix factual errors only when supported by supplied evidence. Never invent facts or sources.",
                "If evidence is insufficient, qualify the claim or say it remains unverified.",
                "Preserve the requested format and language. Return only the revised deliverable.",
                "REVIEW FINDINGS: " + JSON.stringify(findings).slice(0, 5000)
              ].join("\n\n") },
              { role: "user", content: "USER REQUEST:\n" + latestUserMessage + "\n\nORIGINAL DRAFT:\n" + reply.trim() }
            ],
            temperature: 0.15, max_tokens: 1600,
            chat_template_kwargs: { enable_thinking: false }
          });
          const revisedReply = revised?.response || revised?.choices?.[0]?.message?.content;
          if (typeof revisedReply === "string" && revisedReply.trim()) reply = revisedReply.trim();
        } catch { /* Preserve the draft if optional revision is unavailable. */ }
      }
      independentAgents.results.fact_check = factOutcome.status === "fulfilled" ? factOutcome.value : { status: "unavailable" };
      independentAgents.results.quality_control = qualityOutcome.status === "fulfilled" ? qualityOutcome.value : { status: "unavailable" };
      if (factOutcome.status === "fulfilled") independentAgents.used.push("fact_checker");
      if (qualityOutcome.status === "fulfilled") independentAgents.used.push("quality_controller");
    }
    if (task?.id) {
      try {
        await callTaskRpc(env, "transition_agent_task", {
          p_task_id: task.id,
          p_expected_status: "running",
          p_new_status: "completed",
          p_result: { model: getTextModelName(env), routed_to: selectedAgent, output_chars: reply.trim().length, agents_used: independentAgents.used },
          p_error_message: null
        });
      } catch {
        return json({ error: "The response was generated, but its task status could not be saved. Check task tracking before retrying.", code: "TASK_FINALIZE_FAILED" }, 503, origin);
      }
    }
    return json({
      reply: reply.trim(),
      model: getTextModelName(env),
      role: "central_orchestrator",
      routed_to: selectedAgent,
      specialist: specialist.label,
      task_id: task?.id || null,
      task_tracking: task?.id ? "enabled" : "not_configured",
      multi_agent_status: independentAgents.status,
      review_status: reviewStatus,
      agents_used: independentAgents.used,
      task_plan: taskPlan,
      ...(selectedAgent === "video" && independentAgents.results.video_agent?.status === "completed" && independentAgents.results.video_agent?.result?.scenes
        ? { video_plan: independentAgents.results.video_agent.result }
        : {})
    }, 200, origin);
  } catch (error) {
    if (task?.id) {
      try {
        await callTaskRpc(env, "transition_agent_task", {
          p_task_id: task.id,
          p_expected_status: "running",
          p_new_status: "failed",
          p_result: null,
          p_error_message: "AI provider request failed"
        });
      } catch { /* Preserve the original AI error response. */ }
    }
    const message = String(error?.message || "");
    const status = /429|capacity|rate.?limit/i.test(message) ? 429 : 502;
    return json({
      error: status === 429
        ? "The free AI capacity is busy or has reached its daily limit. Please try again later."
        : "Workers AI could not complete this request. Please try again.",
      code: status === 429 ? "AI_CAPACITY_LIMIT" : "AI_PROVIDER_ERROR"
    }, status, origin);
  }
}