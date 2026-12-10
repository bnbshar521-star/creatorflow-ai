# CreatorFlow AI — Open-source runtime

This directory documents the self-hosted runtime that CreatorFlow can connect to. The application remains on Cloudflare Pages; inference services run on infrastructure controlled by the project owner.

## Specialist-agent inference
- The Durable Object specialist agents and the long-running website/app Builder now use the same `functions/lib/open-source-runtime.js` adapter as the chat API.
- When `OLLAMA_BASE_URL` is configured, agent inference is sent to Ollama `/api/chat`; otherwise the existing managed Workers AI path remains available unless `OSS_ONLY=true`.
- Configure `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, and optional `OLLAMA_API_KEY` on **both** the Pages project (for chat/API functions) and the separate `creatorflow-agent-orchestrator` Worker (for specialist agents and Builder). Worker-only settings do not automatically inherit Pages variables.
- For an OSS-only buyer deployment, set `OSS_ONLY=true` and configure the Ollama endpoint on both services. Missing Ollama configuration then fails clearly instead of silently consuming Workers AI quota.
- The repository default remains `qwen3:8b` for a lower-resource starting point. Buyers can set `OLLAMA_MODEL` to a coding-focused model that fits their own hardware; model weights, RAM/VRAM requirements, license and commercial-use terms must be checked for the exact model release.
- Ollama must be reachable from Cloudflare over a secured HTTPS endpoint. Do not expose the Ollama port directly to the public internet. Use an authenticated reverse proxy or private network/tunnel, and keep its credential in server-side secrets.

## Current integration in this branch
- Text model: Ollama /api/chat adapter in functions/lib/open-source-runtime.js.
- Image generation: ComfyUI API adapter in functions/lib/comfyui-runtime.js. Configure COMFYUI_BASE_URL and COMFYUI_WORKFLOW_JSON; the example API workflow is open-source/comfyui-workflow.example.json.
- Default model: qwen3:8b (override with OLLAMA_MODEL). The adapter disables Qwen3 thinking mode for machine-readable agent output and defaults to a 16K context window; override with OLLAMA_NUM_CTX (4K–128K) according to available memory.
- Strict OSS mode: set OSS_ONLY=true. In this mode chat will not fall back to managed Workers AI.
- Configure OLLAMA_BASE_URL as an HTTPS endpoint reachable from Cloudflare Pages. A private laptop service is not reachable from Pages without a properly secured private connection or tunnel.
- Optional OLLAMA_API_KEY is sent as a Bearer token to a trusted HTTPS reverse proxy. It is never exposed to browser code.

## Local development stack
open-source/docker-compose.yml provides Ollama, Qdrant and SearXNG. Ports bind to loopback only.
1. Install Docker Engine and Docker Compose.
2. Copy open-source/.env.example to open-source/.env and replace the example secret.
3. Run: docker compose -f open-source/docker-compose.yml --env-file open-source/.env up -d
4. Pull a model: docker exec -it creatorflow-ollama ollama pull qwen3:8b
5. For local Pages/Functions testing, set OLLAMA_BASE_URL=http://127.0.0.1:11434.
6. Do not expose Ollama, Qdrant, or SearXNG directly to the public internet.

## Planned adapters (not yet connected)
- Images: the ComfyUI API adapter is implemented; a self-hosted ComfyUI server, model checkpoint, and workflow configuration are still required.
- Coding/build execution: OpenHands in a separate isolated sandbox. Never mount a production host filesystem or unrestricted Docker socket into a public customer-facing agent.
- Speech-to-text: Whisper.
- Long-running jobs: durable queue and worker process.
- Document retrieval: Qdrant with an embedding model and per-user access filters.

These are planned integrations, not active production capabilities. Each must be implemented, configured, and tested before being advertised to customers.

## Licensing and model rights
External projects and model weights retain their own licenses and terms. Check the exact release, model card, and license before redistribution or commercial use. Open-source software does not automatically make every model checkpoint or generated asset unrestricted.

## Resource reality
Self-hosting avoids per-request vendor API charges, but not hardware, electricity, bandwidth, storage, maintenance, or capacity costs. Do not advertise unlimited usage until concurrency and resource budgets have been load-tested.
## ComfyUI configuration

Set COMFYUI_BASE_URL to an authenticated HTTPS endpoint reachable by Pages and COMFYUI_WORKFLOW_JSON to the contents of open-source/comfyui-workflow.example.json after replacing YOUR_MODEL_CHECKPOINT.safetensors with a checkpoint installed on your ComfyUI server. The workflow must keep the {{PROMPT}} placeholder. Optional COMFYUI_API_TOKEN or Cloudflare Access service-token variables can protect a reverse-proxy endpoint. Do not publish an unauthenticated ComfyUI server.


## Strict open-source Builder mode
- Project generation uses the self-hosted Ollama adapter only. The /api/build-plan endpoint requires OLLAMA_BASE_URL; if it is absent, Builder returns OPEN_SOURCE_BUILDER_NOT_CONFIGURED instead of falling back to a managed or paid inference provider.
- Configure the self-hosted Ollama service URL and model on both the Pages Functions project and the Builder Durable Object runtime. OLLAMA_MODEL selects the installed model. The host must be an owner-controlled machine or server reachable over HTTPS; localhost is only valid from the same runtime host.
- The Website Builder and App Builder treat the customer's explicit requirements as binding acceptance criteria. They must preserve requested colors, language, brand, layout, pages, workflows, and exclusions. Creative discretion applies only to unspecified details; conflicting instructions require clarification.
- Open-source software and self-hosting remove dependence on expiring third-party AI trial quotas, but do not remove compute, memory, storage, bandwidth, concurrency, or hosting limits. Do not advertise literally unlimited capacity or zero operating cost.


## Buyer handoff
See [BUYER-HANDOFF.md](BUYER-HANDOFF.md) for buyer-side installation, secure endpoint, Cloudflare Worker/Pages configuration, strict-mode verification, and ownership transfer.
