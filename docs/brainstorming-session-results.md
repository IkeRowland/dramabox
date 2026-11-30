**Session Date:** 2026-11-30
**Facilitator:** Business Analyst Mary
**Participant:** Project owner

# Brainstorming Session Results

## Executive Summary

**Topic:** Turn the Huobao Drama pipeline into DramaBox, a paid multi-tenant web app for script generation, character design, storyboard breakdown, and video compositing.

**Session Goals:** Focused recommendation of the best way forward. Preferred stack is Next.js, TypeScript, Tailwind, and Supabase, hosted on Vercel. No desktop or mobile app. Paid SaaS.

**Techniques Used:** Analyst-recommended path (assumption reversal on "reuse almost everything"), in progress.

**Total Ideas Generated:** Session still open. Recommendation recorded below.

### Key Themes Identified:

- The product to keep is the pipeline, not the repository.
- CC BY-NC-SA 4.0 blocks shipping that code as a paid product.
- Vercel is the right home for the web app and the wrong home for ffmpeg and long video jobs.
- Multi-tenant data belongs in Supabase with row-level security, not in a renamed SQLite file.

## Technique Sessions

### Assumption reversal — "use almost everything in huobao-drama" — in progress

**Description:** The starting assumption was to clone Huobao Drama, rename Huobao to DramaBox, and change SQLite to Supabase. Reversing that assumption: the repo is a product reference, and DramaBox is a new codebase.

**Ideas Generated:**

1. Do not fork, rename, or relicense the Huobao Drama clone into the paid product. The clone is at `docs/reference/huobao-drama/`.
2. Treat the four pipeline stages and the four agent roles as the product spec to reimplement.
3. Build DramaBox as a new Next.js app on Vercel, with Supabase as the system of record.
4. Run script, image, video, and ffmpeg work in a durable job runner outside the Vercel request path.
5. Ask the Huobao rights holder for a separate commercial license only if code reuse is still wanted later. Even with that license, the frontend, database, and job runner still have to be rewritten for this stack.

**Insights Discovered:**

- `huobao-drama` is a single-user Nuxt + Hono + SQLite + Electron app. There is no user or tenant model. Media is on local disk. Several database calls are synchronous SQLite.
- The license file is Creative Commons Attribution-NonCommercial-ShareAlike 4.0. A paid SaaS is outside that grant, and a derivative would have to stay under the same license.
- `configs/config.example.yaml` still describes an older MySQL setup. The running app uses SQLite.

**Notable Connections:**

- "Supabase instead of SQLite" and "Next.js on Vercel" already imply a new app. The rename-in-place plan conflicts with the stack the owner actually wants.
- Dropping desktop and mobile removes the Electron app, which is a large part of the current repo.

## Recommendation (analyst, requested)

Build DramaBox as original software.

| Layer | Choice | Role |
| --- | --- | --- |
| Next.js (App Router), TypeScript, Tailwind on Vercel | Web app | Marketing, auth, tenant UI, CRUD |
| Supabase Postgres + Auth + Storage | System of record | Orgs, members, dramas, assets. Row-level security on every tenant table. Private storage prefixed by org id |
| Paystack | Billing | Paid SaaS. Sell credit packs, because video APIs dominate cost. Stripe is not used. |
| Modal | Pipeline compute and ffmpeg | Python functions for script, extract, storyboard, image, video submit, and ffmpeg. Next.js starts them with the Modal JS SDK. Supabase holds job state between stages. Do not keep a container waiting on a video provider. |
| Supabase job rows | Orchestration state | Human approvals and retries live here, not inside one long Modal call |

Tenant shape: `organizations`, `organization_members`, and `organization_id` on every production row. AI provider keys are per organization, not one global settings row.

What to study in the cloned repo, then leave behind: the pipeline order, the four agent roles (`script_rewriter`, `extractor`, `storyboard_breaker`, `prompt_generator`), and the screen flow. Do not copy source, prompts, skills, or assets into DramaBox.

### Model providers

MuAPI is the only generation vendor. Renoise was considered and removed. Modal calls MuAPI. The browser never holds the API key.

- **MuAPI** covers image, video, and audio. REST at `https://api.muapi.ai/api/v1`, header `x-api-key`, submit then poll `GET /predictions/{request_id}/result` or a webhook. Every response includes `cost.amount_usd`. Copy outputs into Supabase Storage. Sandbox keys are for pipeline tests.
- **Router** is a table of MuAPI models, not a second vendor: task, tier (`draft` or `final`), model id, price ceiling. Draft picks the cheapest MuAPI model that meets duration, aspect, and reference-image needs. Final picks the quality default. One model is called per job.
- Script text uses MuAPI's OpenAI-compatible text endpoint when that catalog includes the chat model we need.

### Gaps versus Huobao (product, not code)

Huobao is a single-user studio. These capabilities are in that product and are not yet specified for DramaBox. Rebuild them. Do not copy Huobao's skill files, prompts, or source.

Needed for a usable studio:

- Project create with a locked aspect ratio and a visual style applied to every image prompt.
- Episode source text and a separate shooting script. Progress states across script, assets, storyboard, video, and export.
- Characters, scenes, and props extracted from the script, each with an editable prompt, reference images, and batch image generation.
- Storyboard shots with number, description, duration, image prompt, video prompt, and links to the characters and props in that shot. `@name` in a prompt attaches that asset's reference image.
- Per-shot and batch video generation, failure retry, in-app preview, then an ffmpeg stitch of selected shots and a download.
- A generation-task row per image or video: model, cost, provider request id, status, error. Thumbnails for lists and poster frames for video.
- Content language for generated text (Huobao supports zh, en, ja, ko), separate from the UI language.
- A banned-word list applied before a provider call.

Later, still present in Huobao:

- Per-character voice reference audio passed into video generation.
- Shot controls for first frame, last frame, reference video, and reference audio.
- BGM prompt and sound-effect fields. A subtitle URL column exists, but the merge path that ships is concatenation only.
- Org-editable prompt packs. Huobao stores these as editable skill files. DramaBox should store them as organization rows, not a shared filesystem.
- A cross-project asset library with favorites.

Drop from Huobao: desktop app, auto-update, local disk paths, per-user provider keys, and the direct Volcengine, Gemini, OpenAI, MiniMax, and Wan adapters. MuAPI replaces those adapters.

Still required because Huobao has no tenants: organization roles and invites, credit ledger from MuAPI `amount_usd`, concurrency limits so a batch cannot drain an account, Paystack, a webhook receiver, and a usage history.

## Idea Categorization

### Immediate Opportunities

1. **Original DramaBox app skeleton**
   - Description: Next.js + Supabase Auth + an organizations table, with no Huobao code in the app.
   - Why immediate: Unblocks every later feature and stays inside the license.
   - Resources needed: Supabase project, Vercel project, Paystack account for credit packs.

### Future Innovations

1. **Durable production pipeline**
   - Description: Job runner plus ffmpeg worker behind the four stages.
   - Development needed: Job schema, storage layout, provider adapters.
   - Timeline estimate: After the tenant skeleton exists.

### Moonshots

1. **Commercial license to reuse Huobao code**
   - Description: Written license from the rights holder, then a port.
   - Transformative potential: Saves some domain logic if granted.
   - Challenges to overcome: The license does not exist today, and the stack port is still a rewrite.

### Insights & Learnings

- The valuable asset in the clone is the workflow design. The code is the wrong foundation for a paid multi-tenant Vercel app.

## Action Planning

### Top 3 Priority Ideas

#### #1 Priority: Confirm original build

- Rationale: Paid SaaS cannot ship the CC BY-NC-SA codebase.
- Next steps: Owner confirms DramaBox is original software, and the clone stays a reference only.
- Resources needed: Decision only.
- Timeline: This session.

#### #2 Priority: Tenant skeleton

- Rationale: Every drama, asset, and key must be scoped to an organization before any pipeline work.
- Next steps: Next.js app, Supabase Auth, org and membership tables, RLS, empty project list.
- Resources needed: Supabase project, Vercel project.
- Timeline: First build increment after the decision.

#### #3 Priority: One pipeline stage end to end

- Rationale: Proves the job runner, storage, and a single model provider before building all four agents.
- Next steps: Pick script generation as the first stage. Persist input and output on the drama. Leave video and ffmpeg for the next increment.
- Resources needed: One text-model provider, job runner.
- Timeline: After the tenant skeleton.

## Reflection & Follow-up

### What Worked Well

- Constraints arrived before ideation: stack, hosting, no desktop, paid SaaS.

### Areas for Further Exploration

- Pricing unit: per seat, per episode, or credit wallet.
- Which video providers DramaBox will support on day one.
- Modal is the compute layer for pipeline stages and ffmpeg. Confirmed as the preferred worker, with Supabase as the job state machine.

### Recommended Follow-up Techniques

- First principles: list only what a tenant must be able to do in version one.
- Resource constraints: what ships if the first release has one text model and no video stitch.

### Questions That Emerged

- Will DramaBox be original software, with Huobao used only as a reference?
- Who is the first paying tenant, and what do they finish in one sitting?

### How we proceed

The customer experience is specified in `docs/studio-experience.md`. The interface matches Huobao’s English studio structure from the first screen. Generation is wired in path order, but the rail and the later work surfaces exist immediately, in their empty and blocked states.

Version one of the interface is the full shell: launcher, project, episode list, studio rail, and the five work surfaces. Version one of generation is still the rewrite. Images, storyboard, video, dialogue, and stitch follow. Prompt packs stay later.

The failure analysis is now binding in `docs/brief.md` under Quality requirements. A spoken episode includes the fact ledger, multi-angle sheets, the direction check, one voice stem per line, and a separate lip-sync pass. Those are not deferred.

1. Write a one-page project brief from this session.
2. Scaffold the Next.js app, Supabase Auth, organizations, memberships, and the English studio shell. No Huobao code.
3. Add the job row, Modal, and one MuAPI text call for script rewrite. Use a sandbox key.
4. Add characters, scenes, props, and reference images.
5. Add storyboard breakdown and shot prompts.
6. Add video generation, then ffmpeg stitch and download.
7. Add Paystack credit packs once a real MuAPI charge is recorded on a job. Stripe is not used.

First and last frames, extra reference media, scored background music, discrete sound effects, organization prompt packs, a favorites library, the concurrency cap, a season with shared characters and a continuing fact ledger, invoice-tuned model choice, and a credit price above provider cost are MVP, as written in `docs/brief.md`. Phase 2 and the long-term vision are not deferred.

Supabase and Vercel projects are required at step 2. A MuAPI sandbox key is required at step 3.

---

*Session facilitated using the BMAD-METHOD™ brainstorming framework*
