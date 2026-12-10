# CreatorFlow AI — Buyer handoff: self-hosted open-source AI

This guide is for the buyer/operator who receives the source code. The seller does not need to rent or operate an AI server before sale. The buyer supplies and controls the inference machine or server after handover.

## What is included
- CreatorFlow application source code.
- A text-inference adapter for Ollama's HTTP chat API.
- Specialist agents and the Website/App Builder routed through the Agent Orchestrator Worker.
- Strict mode that refuses managed inference fallback.
- User-brief constraint handling: explicit colors, language, direction, layout, pages and features are passed as binding requirements to planning, generation and review.
- A local Docker Compose starter for Ollama, Qdrant and SearXNG.

This is a self-hosting integration and handoff package, not a claim that a model server is already running. No AI hardware or model weights are bundled with the source.

## Buyer prerequisites
The buyer provides a Linux server or workstation with enough RAM/VRAM for the chosen model and expected concurrency; Docker Engine and Docker Compose plugin or a separately installed Ollama service; a model whose exact release license permits the buyer's intended commercial use; a secure HTTPS route from Cloudflare Workers/Pages to the Ollama host; and Cloudflare account/deployment access and applicable platform resources.

Model size, speed and concurrent-user capacity depend on the buyer's hardware. A small model may run on CPU but can be slow; larger coding models may require substantial GPU memory. Select and test a model against the buyer's actual workload before promising performance.

## 1. Start the local inference stack
From the repository root:
1. Copy open-source/.env.example to open-source/.env.
2. Set a long random SEARXNG_SECRET in that private file.
3. Start services: docker compose -f open-source/docker-compose.yml --env-file open-source/.env up -d
4. Download a model: docker exec -it creatorflow-ollama ollama pull qwen3:8b
5. Test locally: curl http://127.0.0.1:11434/api/tags

The Compose file binds Ollama, Qdrant and SearXNG to loopback. Keep them private. Do not expose port 11434 directly to the public internet.

## 2. Publish a secure Ollama endpoint
Cloudflare Workers cannot reach localhost on the buyer's computer. The buyer must provide a secure HTTPS endpoint reachable by the Cloudflare runtime.

Use an authenticated reverse proxy, private network, or secure tunnel. Require authentication at the proxy and restrict access to the CreatorFlow Worker where possible. Do not put credentials in the URL. Use OLLAMA_API_KEY as a server-side secret only when the chosen proxy expects a Bearer token.

## 3. Configure the Agent Orchestrator Worker
In the Cloudflare Worker named creatorflow-agent-orchestrator, configure these server-side variables:
- OSS_ONLY=true
- OLLAMA_BASE_URL=https://buyer-controlled-secure-endpoint
- OLLAMA_MODEL=qwen3:8b (or a different installed, license-checked model)
- OLLAMA_NUM_CTX=16384 (adjust to the available memory/model)
- OLLAMA_API_KEY as an encrypted secret only if the proxy requires it

Redeploy/restart the Worker after changing settings. The Builder's architect, website/app generation and quality-review Durable Objects use this Worker environment.

## 4. Configure the Pages project for the chat API
For the full chat experience, also configure the same OLLAMA_BASE_URL, OLLAMA_MODEL, and OSS_ONLY=true on the Cloudflare Pages project. Add OLLAMA_API_KEY as an encrypted secret if required. This Pages setting is used by Pages Functions; it is separate from the Worker settings and is not inherited automatically.

The Builder endpoint routes its specialist agents through the Agent Orchestrator Worker. It must not require the Ollama URL to be set on Pages just to start project generation.

## 5. Verify strict mode
- Confirm the Worker has OSS_ONLY=true and the buyer-controlled Ollama endpoint.
- Confirm the exact model is installed (ollama list on the host).
- Submit a website request with a specific color and language, such as a red Arabic landing page.
- Inspect generated files and the quality review to confirm the requested constraints were retained.
- Stop the Ollama service and submit another request. The Builder must return OPEN_SOURCE_RUNTIME_NOT_CONNECTED or an inference failure; it must not silently fall back to a managed AI service.
- Restart Ollama and repeat the test.

A successful deployment or successful ordinary chat message alone does not prove that every Builder agent uses the self-hosted model.

## Configuration ownership
The buyer should rotate all credentials, create their own Cloudflare account access, configure their own endpoint and choose their own model. Never transfer seller secrets, personal tokens, or private account credentials as part of a source-code handoff.

## License and operating-cost notes
Ollama is software for running models; it is not itself a guarantee that every model is open-source or commercially redistributable. Check the exact model license and weights separately. Check each dependency's license before redistribution.

Self-hosting avoids per-request managed AI API subscriptions and expiring provider trial quotas. It does not eliminate hardware, electricity, hosting, bandwidth, maintenance, storage, or capacity costs. It cannot provide literally unlimited compute or guaranteed zero-cost operation.