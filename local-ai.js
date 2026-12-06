/* CreatorFlow AI — opt-in, browser-local text inference.
   The model runs on the visitor's device. No chat prompt is sent to an AI API
   in this mode; model weights are downloaded from Hugging Face on first use
   and cached by the browser when supported. */
(() => {
  "use strict";

  const MODEL_ID = "onnx-community/Qwen2.5-0.5B-Instruct";
  const TRANSFORMERS_URL = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2";
  let generatorPromise = null;
  let runtimePromise = null;

  async function loadRuntime() {
    if (!runtimePromise) {
      runtimePromise = import(TRANSFORMERS_URL).then((runtime) => {
        runtime.env.allowLocalModels = false;
        runtime.env.allowRemoteModels = true;
        runtime.env.useBrowserCache = true;
        return runtime;
      }).catch((error) => {
        runtimePromise = null;
        throw new Error("تعذر تحميل محرك الذكاء المحلي. تحقق من اتصال الإنترنت ثم حاول مجدداً. " + (error?.message || ""));
      });
    }
    return runtimePromise;
  }

  async function createGenerator(onProgress) {
    const runtime = await loadRuntime();
    const progress_callback = (event) => {
      if (!event || typeof event !== "object") return;
      if (event.status === "progress" && Number.isFinite(event.progress)) {
        onProgress?.({ status: "download", progress: Math.max(0, Math.min(100, Math.round(event.progress))) });
      } else if (event.status === "initiate") {
        onProgress?.({ status: "download", progress: 0, file: event.file || "" });
      } else if (event.status === "done") {
        onProgress?.({ status: "download", progress: 100, file: event.file || "" });
      }
    };

    const preferredDevice = navigator.gpu ? "webgpu" : "wasm";
    try {
      onProgress?.({ status: "loading", device: preferredDevice });
      return await runtime.pipeline("text-generation", MODEL_ID, {
        dtype: "q4",
        device: preferredDevice,
        progress_callback
      });
    } catch (firstError) {
      if (preferredDevice !== "webgpu") throw firstError;
      onProgress?.({ status: "loading", device: "wasm-fallback" });
      return runtime.pipeline("text-generation", MODEL_ID, {
        dtype: "q4",
        device: "wasm",
        progress_callback
      });
    }
  }

  async function getGenerator(onProgress) {
    if (!generatorPromise) {
      generatorPromise = createGenerator(onProgress).catch((error) => {
        generatorPromise = null;
        throw error;
      });
    }
    return generatorPromise;
  }

  async function generate({ messages, onProgress, onChunk, signal }) {
    if (!Array.isArray(messages) || !messages.length) throw new Error("لا توجد رسالة لتوليد الرد.");
    if (signal?.aborted) throw new DOMException("Generation cancelled", "AbortError");
    const runtime = await loadRuntime();
    const generator = await getGenerator(onProgress);
    if (signal?.aborted) throw new DOMException("Generation cancelled", "AbortError");

    let streamed = "";
    const streamer = new runtime.TextStreamer(generator.tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: (piece) => {
        if (typeof piece === "string" && piece) {
          streamed += piece;
          onChunk?.(streamed);
        }
      }
    });

    const output = await generator(messages, {
      max_new_tokens: 420,
      do_sample: true,
      temperature: 0.55,
      repetition_penalty: 1.08,
      streamer,
      signal
    });
    if (signal?.aborted) throw new DOMException("Generation cancelled", "AbortError");

    const generated = output?.[0]?.generated_text;
    let reply = "";
    if (Array.isArray(generated)) {
      const last = generated[generated.length - 1];
      reply = typeof last?.content === "string" ? last.content : "";
    } else if (typeof generated === "string") {
      reply = generated;
    }
    reply = (reply || streamed).trim();
    if (!reply) throw new Error("النموذج المحلي لم يُنتج رداً. حاول برسالة أقصر.");
    onChunk?.(reply);
    return reply;
  }

  window.CreatorFlowLocalAI = {
    model: MODEL_ID,
    generate,
    isSupported: () => !!(window.WebAssembly && window.fetch && window.indexedDB)
  };
})();
