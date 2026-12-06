# CreatorFlow AI — Open-source runtime

This directory documents the self-hosted runtime that CreatorFlow can connect to. The application remains on Cloudflare Pages; inference services run on infrastructure controlled by the project owner.

## Current integration in this branch
- Strict zero-vendor-inference mode is enabled in both Pages and the specialist Durable Object Worker with `OSS_ONLY=true`. If the self-hosted Ollama endpoint is missing, inference fails closed instead of silently billing a managed model.
- The specialist Worker uses its own small Ollama adapter (`agent-orchestrator/oss-runtime.js`); its environment is separate from Pages, so configure `OLLAMA_BASE_URL` in BOTH Cloudflare deployments when you later connect a secured host.
- Text model: Ollama `/api/chat` adapters in `functions/lib/open-source-runtime.js` (Pages) and `agent-orchestrator/oss-runtime.js` (specialist Durable Objects).
- Image generation: ComfyUI API adapter in functions/lib/comfyui-runtime.js. Configure COMFYUI_BASE_URL and COMFYUI_WORKFLOW_JSON; the example API workflow is open-source/comfyui-workflow.example.json.
- Default model: qwen3:8b (override with OLLAMA_MODEL).
- Strict OSS mode: set OSS_ONLY=true. In this mode chat will not fall back to managed Workers AI.
- Configure `OLLAMA_BASE_URL` as an HTTPS endpoint reachable from BOTH Cloudflare Pages and the specialist Worker. A private laptop service is not reachable from Cloudflare without a properly secured private connection or tunnel. Do not deploy an unauthenticated public endpoint.
- Optional OLLAMA_API_KEY is sent as a Bearer token to a trusted HTTPS reverse proxy. It is never exposed to browser code.

## Local development stack
open-source/docker-compose.yml provides Ollama, Qdrant, SearXNG, Whisper and Docling. All service ports bind to loopback only.
1. Install Docker Engine and Docker Compose.
2. Copy open-source/.env.example to open-source/.env and replace the example secret.
3. Run: docker compose -f open-source/docker-compose.yml --env-file open-source/.env up -d
4. Pull a model: docker exec -it creatorflow-ollama ollama pull qwen3:8b
5. Start the Whisper service; its first start downloads model files and needs disk space and internet access.
6. For local Pages/Functions testing, set `OLLAMA_BASE_URL=http://127.0.0.1:11434` and `WHISPER_BASE_URL=http://127.0.0.1:9000`.
7. Set `WHISPER_API_KEY` in the Pages secrets and `WHISPER_BASE_URL` to a secured HTTPS endpoint before enabling remote transcription. Never expose port 9000 publicly without HTTPS and authentication.
8. For document extraction, set `DOCLING_SERVE_API_KEY` in `open-source/.env`, start the Docling service, then set `DOCLING_BASE_URL` and `DOCLING_API_KEY` in the Pages secrets. Use a secured HTTPS endpoint for remote deployments.
9. For live search, set `SEARXNG_BASE_URL` to the secured HTTPS endpoint in Pages. If protected by Cloudflare Access, also set `SEARXNG_ACCESS_CLIENT_ID` and `SEARXNG_ACCESS_CLIENT_SECRET` as Pages secrets. In `OSS_ONLY=true`, paid/managed Tavily and Google API search fallbacks are skipped.
10. Do not expose Ollama, Qdrant, SearXNG, Whisper, or Docling directly to the public internet.

## Integration status
- Images: the ComfyUI API adapter is implemented; a self-hosted ComfyUI server, model checkpoint, and workflow configuration are still required before image generation is live in OSS-only mode.
- Coding/build execution: the specialist agent pipeline is wired for self-hosted Ollama, but actual code execution still needs a separately isolated sandbox. OpenHands is a candidate, not yet integrated. Never mount a production host filesystem or unrestricted Docker socket into a public customer-facing agent.
- Speech-to-text: self-hosted Whisper server (`hwdsl2/whisper-server`) with an authenticated OpenAI-compatible transcription endpoint; the adapter is implemented, but the server must be deployed and configured. Arabic transcription depends on a multilingual Whisper model.
- Text-to-speech: not connected yet. Arabic voice generation remains unavailable until a self-hosted TTS engine and a voice model with a compatible license are selected and tested.
- Long-running jobs: Durable Object task-planning/checkpoint components exist; a complete background execution queue and isolated runner remain unfinished.
- Document extraction: self-hosted Docling Serve for PDF, DOCX, XLSX, PPTX, and other supported office formats; the upload endpoint and browser attachment flow are implemented, but the server must be deployed and configured.
- Document retrieval: Qdrant is included in the local stack; embeddings, ingestion, and per-user access filters are still pending.

The adapters and upload flows are present in this branch, but the local services are not deployed or connected to the production Pages environment. Treat these capabilities as unavailable until each service is securely configured and passes an end-to-end test.

## Licensing and model rights
External projects and model weights retain their own licenses and terms. Check the exact release, model card, and license before redistribution or commercial use. Open-source software does not automatically make every model checkpoint or generated asset unrestricted.

## Resource reality
Self-hosting avoids per-request vendor API charges, but not hardware, electricity, bandwidth, storage, maintenance, or capacity costs. Do not advertise unlimited usage until concurrency and resource budgets have been load-tested.
## ComfyUI configuration

Set COMFYUI_BASE_URL to an authenticated HTTPS endpoint reachable by Pages and COMFYUI_WORKFLOW_JSON to the contents of open-source/comfyui-workflow.example.json after replacing YOUR_MODEL_CHECKPOINT.safetensors with a checkpoint installed on your ComfyUI server. The workflow must keep the {{PROMPT}} placeholder. Optional COMFYUI_API_TOKEN or Cloudflare Access service-token variables can protect a reverse-proxy endpoint. Do not publish an unauthenticated ComfyUI server.

## Self-hosted speech-to-text

The `whisper` service exposes a loopback-only port 9000 and requires `WHISPER_API_KEY`. The Pages endpoint uses `WHISPER_BASE_URL` and forwards uploaded audio to `/v1/audio/transcriptions`. This path is preferred over managed transcription when configured. It does not enable text-to-speech; Arabic TTS remains a separate planned integration.

## Self-hosted search

The `searxng` service is available in the local stack. In strict `OSS_ONLY=true` mode, the research endpoint skips managed Tavily and Google API fallbacks and uses CreatorFlow's D1 index followed by self-hosted SearXNG. For a remote deployment, set `SEARXNG_BASE_URL` to an authenticated HTTPS endpoint; Cloudflare Access service-token headers are supported.

## Self-hosted document extraction

The `docling` service listens on loopback port 5001 and requires `DOCLING_SERVE_API_KEY`. CreatorFlow forwards supported document uploads to `POST /v1/convert/file` and requests Markdown output. The service URL and API key are configured only on the server (`DOCLING_BASE_URL` and `DOCLING_API_KEY`); neither is exposed to the browser. The initial service startup may download model assets and requires sufficient disk space and memory.
