# Self-hosted runtime deployment and readiness

CreatorFlow's Pages Functions are the application layer. They do not host an Ollama model process or its model weights. The model runtime must run on a separate, continuously reachable HTTPS host.

## Required core inference service

1. Provision an online host that can run Ollama and the selected model. A small CPU-only free instance may be too slow or may sleep; do not describe it as unlimited or production-ready.
2. Install and pull the exact model configured for CreatorFlow (default: `qwen3:8b`).
3. Expose Ollama only through HTTPS and protect it with an authentication gateway or a strong bearer token. Do not expose an unauthenticated Ollama port to the public internet.
4. In Cloudflare Pages environment variables for the intended environment, set:
   - `OLLAMA_BASE_URL`: HTTPS base URL only, without credentials, query string, or fragment.
   - `OLLAMA_API_KEY`: bearer token if the gateway requires it.
   - `OLLAMA_MODEL`: exact installed model tag.
   - Keep `OSS_ONLY=true`.
5. Sign in with Google and call `GET /api/health` with the user's Supabase access token. The endpoint probes `/api/tags` and confirms the configured model tag is installed.
6. Only after the endpoint reports `central_model.status=ready` should `OSS_SPECIALISTS_READY=true` be set. Recheck `/api/health` after saving the variable and redeploying.

The health endpoint returns configuration/readiness states only. It never returns service URLs, API tokens, or other secrets. A service reported as configured still needs an end-to-end feature test.

## Optional open-source services

- Live search: deploy SearXNG behind HTTPS and set `SEARXNG_BASE_URL`. The D1 index alone is only a private index and does not provide live web search.
- Document extraction: deploy Docling and set `DOCLING_BASE_URL` plus `DOCLING_API_KEY` if enabled by the service.
- Speech-to-text: deploy a compatible Whisper HTTP server and set `WHISPER_BASE_URL` plus `WHISPER_API_KEY` if required.
- Image generation: deploy ComfyUI with a tested API workflow containing the `{{PROMPT}}` placeholder; set `COMFYUI_BASE_URL` and `COMFYUI_WORKFLOW_JSON`. Image generation remains secondary and should have explicit user quotas.
- Video generation remains deferred. The browser-based renderer is not a text-to-video model.

## Safety and cost policy

Do not enable metered Workers AI, Google model APIs, Tavily, paid hosted inference, or other paid services as a fallback while strict OSS mode is enabled. Do not merge the runtime-readiness changes into the production branch until the model host has been configured and verified. Free compute is limited, may sleep, and is not a promise of unlimited inference.
