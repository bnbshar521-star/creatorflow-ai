# CreatorFlow AI review pipeline

The chat response pipeline now has three additional Durable Object agents:

- **Research Analyst**: organizes source excerpts supplied by the application. It does not browse the internet itself and must not invent citations.
- **Fact Checker**: checks draft claims against the user's request and supplied source excerpts; unsupported claims are marked unverified.
- **Quality Controller**: reviews completeness, relevance, clarity, consistency, safety, and honest tool-use descriptions.

For non-trivial requests, Fact Checker and Quality Controller review the first draft in parallel. When either flags a revision, the central Workers AI model gets one correction pass before delivery.

All current agents use the existing Cloudflare Workers AI model binding. Claude is not connected; adding Claude later requires a separately configured provider integration and credentials. Live web research also remains dependent on a working search-provider route and supplied source excerpts.
