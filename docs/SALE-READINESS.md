# CreatorFlow AI — Sale Readiness & Buyer Due Diligence

Last reviewed: 2026-12-10

This document describes the current project honestly for prospective buyers. It is not a claim that every planned capability is complete or production-certified.

## Project
- Name: CreatorFlow AI
- Live preview: https://creatorflow-ai-at6.pages.dev
- Main source repository: https://github.com/bnbshar521-star/creatorflow-ai
- Generated-project repository (configured separately): https://github.com/bnbshar521-star/creatorflow-projects

## What is present in the codebase
- A Cloudflare Pages application with server-side API routes.
- Google sign-in integration using Supabase.
- A search/research route backed by an owned Cloudflare D1 full-text index (SQLite FTS5).
- Documentation for search scaling, GitHub project-repository setup, platform expansion, pre-release acceptance testing, and open-source AI handoff.
- GitHub Actions validation has passed in the latest reviewed run (confirm again before transfer).

## Important limitations — disclose before any sale
- The owned search index is a private, growing index, not a complete index of the public internet. It requires permitted pages to be ingested.
- A 2–7 second response time is an optimization target, not a guarantee.
- 100,000 concurrent searches have not been load-tested or certified.
- Search fallback providers may be blocked, change markup, impose limits, or become unavailable.
- The full authenticated workflow for generating, saving, editing, and independently publishing a complete customer project has not yet passed end-to-end acceptance testing.
- Dedicated GitHub project-repository configuration alone does not prove that project saving or publishing is complete.
- Standalone project publishing requires a correctly scoped Cloudflare API token configured by the owner. Never put the token in source code or share it in chat.
- Any model inference endpoint, Cloudflare, Supabase, GitHub, domain, and other third-party services may require buyer-owned accounts, secrets, and ongoing usage charges.
- No revenue, paying customers, or commercial performance is represented as verified.

## Required seller checks before accepting payment
- [ ] Add the required Cloudflare Pages API token as a production secret using the documented least-privilege scope; do not disclose it to the buyer.
- [ ] Recheck the live health endpoint after redeployment.
- [ ] Test Google sign-in with a real test account.
- [ ] Generate a multi-page website and verify every expected source file is complete and non-empty.
- [ ] Verify preview, persistence, edit/regeneration, and standalone deployment from start to finish.
- [ ] Verify GitHub backup to the dedicated projects repository.
- [ ] Run the documented pre-release acceptance matrix and record pass/fail evidence.
- [ ] Review repository license, third-party licenses, assets, and ownership before promising any exclusive rights.
- [ ] Remove personal data, rotate all secrets, and transfer service ownership securely only after a written agreement.

## Buyer handover should include
- Source code and commit reference.
- Setup and deployment documentation.
- Inventory of required services and environment-variable names (never secret values).
- Known limitations and test evidence.
- A written list of what is included and excluded.
- A secure account/ownership transfer plan agreed by both parties.

## Sale representation
Until all required acceptance checks pass, describe this as a working software project/prototype with documented components and remaining integration/testing work. Do not advertise it as a fully autonomous, unlimited, zero-cost, production-proven platform.
