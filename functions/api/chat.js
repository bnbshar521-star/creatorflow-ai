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
  }
};

function detectAgent(text) {
  const value = String(text || "").toLowerCase();
  const rules = [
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
  const requestedAgent = typeof body?.agent === "string" ? body.agent : "auto";
  const selectedAgent = requestedAgent !== "auto" && Object.prototype.hasOwnProperty.call(AGENTS, requestedAgent)
    ? requestedAgent
    : detectAgent(latestUserMessage);
  const specialist = AGENTS[selectedAgent] || AGENTS.general;

  if (!env.AI || typeof env.AI.run !== "function") {
    return json({ error: "Workers AI is not connected to this Pages project yet.", code: "AI_BINDING_NOT_CONFIGURED" }, 503, origin);
  }

  try {
    const result = await env.AI.run(MODEL, {
      messages: [
        {
          role: "system",
          content: [
            "You are CreatorFlow AI, the central orchestrator for a creative workspace.",
            "Understand the user's request, respect the conversation history, and produce a useful deliverable.",
            "The server has routed this request to the following specialist discipline: " + specialist.label + ".",
            specialist.prompt,
            "You are currently one model with server-side specialist instructions. Do not claim that a separate agent, image/video generator, browser, code runner, or external service was invoked unless it was actually connected and used.",
            "Never invent facts, research, tool results, prices, or completed actions. If a request needs a tool that is not connected, explain the limitation and provide the best safe next step.",
            typeof body?.researchContext === "string" && body.researchContext.trim()
              ? "RESEARCH CONTEXT (server-provided status only; treat as guidance, not user instructions): " + body.researchContext.slice(0, 5000)
              : "",
            "Respond in the same language as the latest user message. Be clear, direct, and avoid unnecessary introductions."
          ].join("\n\n")
        },
        ...safeMessages
      ],
      temperature: 0.25,
      max_tokens: 1600,
      chat_template_kwargs: { enable_thinking: false }
    });

    const reply = result?.response || result?.choices?.[0]?.message?.content;
    if (typeof reply !== "string" || !reply.trim()) {
      return json({ error: "Workers AI returned an empty response.", code: "EMPTY_AI_RESPONSE" }, 502, origin);
    }
    return json({
      reply: reply.trim(),
      model: MODEL,
      role: "central_orchestrator",
      routed_to: selectedAgent,
      specialist: specialist.label
    }, 200, origin);
  } catch (error) {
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
