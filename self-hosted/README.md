# CreatorFlow self-hosted inference

This stack runs the open-weight Qwen 3 8B model on a computer you control. It does not use a paid model API or Cloudflare Workers AI for text generation.

## Important limits

- This is not unlimited compute: replies are limited by the computer's RAM, CPU/GPU, electricity, and uptime.
- The computer must remain on and connected for the website to use it.
- Qwen 3 8B is a practical starting point, not a guarantee of ChatGPT-level quality.
- Do not expose Ollama port 11434 directly to the internet.
- Keep the gateway token private. Never commit the .env file or paste the token into chat.

## Start the local model

1. Install Docker Engine or Docker Desktop on a computer with enough memory for Qwen 3 8B (plan for roughly 8–12 GB of available RAM; a capable GPU improves speed).
2. In this folder, create .env with a long random token:
   \`\`\`env
   OLLAMA_GATEWAY_TOKEN=replace-with-a-random-secret-at-least-32-characters
   \`\`\`
3. Start the services:
   \`\`\`bash
   docker compose -f compose.yaml up -d
   \`\`\`
4. Wait for the first model download to finish:
   \`\`\`bash
   docker logs -f creatorflow-model-init
   \`\`\`
5. Check the local gateway:
   \`\`\`bash
   curl -H "Authorization: Bearer YOUR_TOKEN" http://127.0.0.1:8787/health
   \`\`\`

The gateway binds only to localhost. To connect Cloudflare Pages, expose only port 8787 through a Cloudflare Tunnel hostname, and keep the bearer token enabled. Do not publish port 11434. Configure these Pages environment variables after the tunnel is running:

- OLLAMA_BASE_URL=https://YOUR-TUNNEL-HOSTNAME
- OLLAMA_API_KEY=the-same-long-random-token
- OLLAMA_MODEL=qwen3:8b
- OSS_ONLY=true

Use the same variables in the environment that serves the production site only after validating the preview deployment. Do not put secrets in wrangler.toml, source code, or Git.

## Stop

\`\`\`bash
docker compose -f compose.yaml down
\`\`\`

Model data remains in the Docker volume. To remove the downloaded model as well, use docker compose -f compose.yaml down -v.

## Connect the local gateway to a preview deployment

For a short connectivity test, install `cloudflared` on the same computer and run:

```bash
cloudflared tunnel --url http://localhost:8787
```

Cloudflare prints a temporary HTTPS hostname. It changes when the quick tunnel is restarted, so it is for testing only. Put that hostname (without a trailing slash) in the **preview** Pages variable `OLLAMA_BASE_URL`, and set `OLLAMA_API_KEY` to the same secret used by the gateway. Keep `OSS_ONLY=true` so the application does not silently switch to a metered hosted model.

For a permanent setup, create a named Cloudflare Tunnel in the Cloudflare dashboard, route a hostname you control to `http://localhost:8787`, and run the tunnel as a service on the model computer. Keep the gateway token enabled; never expose the Ollama port itself. Test preview first. Production must remain unchanged until the end-to-end chat test passes.
