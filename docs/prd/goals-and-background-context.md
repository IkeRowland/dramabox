# Goals and Background Context

### Goals

- A member can sign in, create a project, and walk an English studio from raw text to a downloaded episode without holding a provider key.
- A season reuses one cast and a fact ledger that carries forward, and it has a declared ending.
- A shot that fails direction, identity, wardrobe, or a broken hand never calls the video model and never spends credits.
- Every spoken line has one voice stem and one synced face. Model audio inside a clip is discarded.
- The merge matches grade and loudness, ducks music and sound effects under dialogue, and renders titles in the app.
- Every MuAPI call stores `amount_usd`. The credit charged is higher than that cost. Paystack sells the credit packs.
- A file that succeeds at the provider and fails to land is recovered before a second charge is offered.

### Background Context

DramaBox is a paid multi-tenant web studio for short-drama production. Creators currently split script, character, storyboard, and video work across separate tools. Public complaints about those tools, recorded in `docs/ai-drama-failure-analysis.md`, show plot amnesia, faces that change with the angle, eyelines that miss, the wrong mouth, per-shot audio, and credit burn from retries. Audience complaints about published microdramas are led by bad endings, padding, and repeated tropes, not by render polish.

The product decision is original software. Huobao Drama is a reference for the English studio journey in `docs/studio-experience.md` and is not imported. Its license, CC BY-NC-SA 4.0, forbids selling that codebase. The owner has put the former phase-2 and long-term lists into this release: first and last frames, extra references, scored music, sound effects, prompt packs, favorites, a concurrency cap, a season, invoice-tuned model choice, and a credit price above provider cost. More interface languages, seat plans, and higher-resolution defaults stay out.

This PRD states what the release must do. It leaves schema, routes, and model-provider adapters to the architecture.

### Change Log

| Date | Version | Description | Author |
| --- | --- | --- | --- |
| 2026-11-30 | 0.1 | Full PRD drafted in YOLO mode from `docs/brief.md`, `docs/studio-experience.md`, and `docs/ai-drama-failure-analysis.md`. | PM |
| 2026-11-30 | 0.2 | Kept the reference studio fields and added the research gates those fields were missing. | PM |
