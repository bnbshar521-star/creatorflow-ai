# CreatorFlow Open-Source Builder Runtime

## Goal

The Builder can run in strict self-hosted inference mode so its planning, website-builder, app-builder, and quality-review agents do not fall back to a managed model provider.

This does **not** make compute, memory, network, storage, or hosting unlimited or automatically free. Capacity depends on the machine running the model and the deployment limits of the application platform.

## Required runtime

1. Install Ollama on a computer or server that you control.
2. Pull a model whose model-card license permits your intended commercial use. The current adapter default is `qwen3:8b`; verify the exact model tag and license before using it commercially.
3. Make the Ollama API reachable by the Agent Orchestrator Worker over HTTPS. For a machine behind a home router, use a secure tunnel or a properly secured server endpoint. Do not expose an unauthenticated Ollama port to the public internet.
4. In the **creatorflow-agent-orchestrator Worker** environment (not only the Pages project), configure:
   - `OSS_ONLY=true`
   - `OLLAMA_BASE_URL=https://your-secure-ollama-endpoint`
   - `OLLAMA_MODEL=qwen3:8b` (or another verified model tag)
   - `OLLAMA_API_KEY` only if the endpoint requires a bearer token
   - Optionally `OLLAMA_NUM_CTX` to a value supported by the model and available memory
5. Restart/redeploy the Agent Orchestrator Worker after changing variables.
6. Send a test build request and confirm the response contains generated files and a successful quality review. A successful chat response alone is not proof that the Builder ran on the self-hosted model.

## Strict open-source behavior

- With `OSS_ONLY=true`, the Agent Orchestrator accepts only a configured `OLLAMA_BASE_URL`; it must not use the Cloudflare Workers AI binding as a fallback.
- If Ollama is missing or unreachable, generation must fail visibly. Do not silently switch to a managed model.
- The Builder endpoint routes to the configured specialist agents. The model runtime variables belong to the Agent Orchestrator Worker because that Worker owns the Durable Objects and inference adapter.
- Keep `OLLAMA_API_KEY` server-side. Never put it in browser code, GitHub source files, or public build output.

## User-instruction fidelity

The Builder extracts explicit colors and text direction from the user's brief and passes the full brief plus a binding constraint rule to the architect, builder, retry, and quality-review stages. The user brief remains the source of truth. The model may choose implementation details only where the user has left freedom. Conflicting requirements should produce a clarification request, not a silent design substitution.

## Operational reality

A self-hosted model removes per-request model-provider subscriptions and provider trial quotas, but it does not create infinite inference. The host computer/server must remain powered and reachable; RAM/VRAM, context size, concurrency, network, Cloudflare request limits, and storage remain finite. A production service needs capacity planning, queueing, isolation, monitoring, and abuse protection before promising high-volume customer access.
