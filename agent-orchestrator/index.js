import { DurableObject } from "cloudflare:workers";

const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const MAX_INPUT_CHARS = 7000;

function parseStructuredOutput(value) {
  const raw = String(value || "").trim();
  const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try { return JSON.parse(cleaned.slice(start, end + 1)); } catch {}
    }
    return { parse_error: true, raw_output: raw.slice(0, 3000) };
  }
}

async function runAgent(ctx, env, request, config) {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!env.AI || typeof env.AI.run !== "function") {
    return Response.json({ error: "Workers AI binding is unavailable." }, { status: 503 });
  }

  let input;
  try { input = await request.json(); }
  catch { return Response.json({ error: "Invalid JSON." }, { status: 400 }); }

  const latestUserMessage = String(input?.latestUserMessage || "").slice(0, 5000);
  if (!latestUserMessage.trim()) {
    return Response.json({ error: "A latest user message is required." }, { status: 400 });
  }

  const recentHistory = Array.isArray(input?.recentHistory)
    ? input.recentHistory.slice(-8).map((item) => ({
        role: item?.role === "assistant" ? "assistant" : "user",
        content: String(item?.content || "").slice(0, 1400)
      }))
    : [];
  const conversationMemory = String(input?.conversationMemory || "").slice(0, 2500);

  const promptData = JSON.stringify({
    latestUserMessage,
    recentHistory,
    conversationMemory
  }).slice(0, MAX_INPUT_CHARS);

  try {
    const modelResult = await env.AI.run(MODEL, {
      messages: [
        {
          role: "system",
          content: config.systemPrompt + "\n\nReturn ONLY one valid JSON object. Do not use Markdown fences. Do not invent missing details. If uncertain, mark uncertainty explicitly."
        },
        { role: "user", content: promptData }
      ],
      temperature: 0.1,
      max_tokens: config.maxTokens,
      chat_template_kwargs: { enable_thinking: false }
    });

    const raw = modelResult?.response || modelResult?.choices?.[0]?.message?.content || "";
    if (typeof raw !== "string" || !raw.trim()) {
      throw new Error("The model returned an empty result.");
    }

    const result = parseStructuredOutput(raw);
    await ctx.storage.put("last_run", {
      agent: config.name,
      status: result.parse_error ? "parse_error" : "completed",
      at: new Date().toISOString(),
      input_chars: promptData.length
    });

    return Response.json({
      agent: config.name,
      model: MODEL,
      result,
      status: result.parse_error ? "parse_error" : "completed"
    });
  } catch {
    await ctx.storage.put("last_run", {
      agent: config.name,
      status: "failed",
      at: new Date().toISOString(),
      input_chars: promptData.length
    });
    return Response.json({ error: "Agent inference failed.", agent: config.name }, { status: 502 });
  }
}

export class MessageAnalysisAgent extends DurableObject {
  fetch(request) {
    return runAgent(this.ctx, this.env, request, {
      name: "message_analysis",
      maxTokens: 650,
      systemPrompt: [
        "You are the Message Analysis Agent for CreatorFlow AI.",
        "Analyze the user's message and the supplied conversation context without answering the user.",
        "Identify message type, language, key facts, explicit constraints, implied constraints, entities, and complexity.",
        "Return JSON with keys: message_type (greeting|question|task|command|feedback|other), language, key_points (array), explicit_constraints (array), implied_constraints (array), referenced_entities (array), complexity (simple|moderate|complex), uncertainty_notes (array).",
        "Do not infer personal facts that are not present. Keep each item concise."
      ].join(" ")
    });
  }
}

export class IntentUnderstandingAgent extends DurableObject {
  fetch(request) {
    return runAgent(this.ctx, this.env, request, {
      name: "intent_understanding",
      maxTokens: 650,
      systemPrompt: [
        "You are the Intent Understanding Agent for CreatorFlow AI.",
        "Determine what outcome the user is trying to achieve, not merely the literal wording.",
        "Use conversation context to resolve references. Distinguish the requested deliverable from optional ideas.",
        "Return JSON with keys: primary_intent, secondary_intents (array), desired_deliverable, success_criteria (array), user_constraints (array), ambiguity (low|medium|high), clarification_needed (boolean), clarification_question (string).",
        "If the request is clear enough, clarification_needed must be false and clarification_question must be empty.",
        "Never invent preferences, capabilities, or facts."
      ].join(" ")
    });
  }
}

export default {
  async fetch() {
    return new Response("Not found", { status: 404 });
  }
};
