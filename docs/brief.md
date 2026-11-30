# Project Brief: DramaBox

## Executive Summary

DramaBox is a paid web studio that takes a story from raw text to a finished short-drama season: script, characters, scenes, props, storyboard, shot videos, dialogue, sound, and a merged film for each episode. Creators and small teams currently split that work across separate writing, image, and video tools, then lose the plot, the faces, the eyelines, and the mouths, and have no single place to see what a batch will cost. DramaBox keeps the whole path in one English studio, on one organization account. Credits are spent only after the customer can see the cost, and only after the shot has passed the continuity checks in the quality requirements below.

## Problem Statement

A short drama needs a shooting script that remembers its own facts, faces that survive a new angle, a shot list that keeps screen direction, clips where the right person speaks, and a cut whose grade and loudness match. Public complaints about tools in this category, written up in `docs/ai-drama-failure-analysis.md`, show those breaks as the normal result of prompting a video model and hoping. Doing the work by hand means re-uploading references, retyping prompts, and paying for failed generations that are hard to recover. A local single-user app can run the pipeline, but it cannot be sold as a multi-tenant service: there is no organization, no credit ledger, and the customer is asked to hold provider keys and media on their own machine. The cost of video makes an unconfirmed batch, and a batch that skips the continuity checks, the most expensive mistake in the product.

## Proposed Solution

Build DramaBox as original software. The studio matches the English short-drama workbench described in `docs/studio-experience.md`: a project launcher, an episode list, and a left rail through raw text, rewrite, assets, video production, dialogue, and merge. Supabase holds the organization, the project, the scene graph, and the files. Modal runs each generation step and ffmpeg. MuAPI is the only model vendor. The customer never sees a provider key. A draft tier picks the cheapest MuAPI model that meets the shot, and a final tier picks the quality default. A batch confirms shot count, duration, model, resolution, and credit cost before it starts. A continuity failure never starts that batch. A file that fails to land is recovered before a second charge is offered. The quality bar is that a bad take does not reach the timeline, is not billed twice, and does not erase an approved still. The product does not promise that every generated face, hand, and mouth will be correct.

## Target Users

### Primary User Segment: Short-drama creator

An independent creator or a small production team. They start from a novel, an outline, or shot notes, and they need a watchable season in 16:9 or 9:16. They work in a browser, in English. They will pay with credits if the studio shows progress, blocks the next stage until the current one is ready, and does not silently bill a retry.

### Secondary User Segment: Organization owner

The person who creates the workspace, invites members, sets the visual styles and banned words, and pays the bill. They need a balance, a history of generations, and a cap so one batch cannot empty the account.

## Goals & Success Metrics

### Business Objectives

- Launch a paid web app that records MuAPI’s `amount_usd` on every generation and sells that usage as DramaBox credits.
- Keep provider cost and customer price on the same job row, so margin is visible per episode.

### User Success Metrics

- A new member can create a project, paste source text, and receive an editable shooting script without leaving the studio.
- A finished episode has a locked script, a stored fact ledger, an approved multi-angle sheet for every speaking character, an image for every scene and prop, a main video for every shot that passed the direction check, one voice stem and one synced face per spoken line, and a downloadable merge.
- A failed delivery offers recovery before it offers a new paid generation.
- A shot that fails the direction, identity, or hand check never calls the video model.

### Key Performance Indicators (KPIs)

- **Time to first script:** minutes from project creation to a saved rewrite. Target to set after the first sandbox run.
- **Shot completion:** share of shots in an episode that have a main video. Target for a finished episode: 100% of shots that passed the continuity checks.
- **Blocked before spend:** count of continuity rejects that never created a MuAPI video job.
- **Recovered deliveries:** share of provider successes that land in Supabase Storage without a second submit.
- **Gross margin per job:** DramaBox credit price minus MuAPI `amount_usd`. Target to set with the pricing decision.

## MVP Scope

### Core Features (Must Have)

- **English studio shell:** launcher, project page, episode list, left rail, and the five work surfaces, including empty and blocked states. Specified in `docs/studio-experience.md`.
- **Accounts:** sign-in, one organization, members, and row-level security. Every project belongs to an organization.
- **Project setup:** name, visual style, and an aspect ratio that cannot be changed later. The style is applied to image prompts.
- **Script:** raw text, AI rewrite through Modal and MuAPI, skip-rewrite, edit, and save. Banned words are applied on save. Saving the approved script writes the fact ledger in the quality requirements and locks it. Images stay blocked until that lock.
- **Assets:** extract characters, scenes, and props; edit their facts; generate or upload stills; batch the three kinds. Each character is an approved multi-angle sheet, not one portrait. Character, scene, and prop prompts follow the three recipes in the studio spec and must match the locked ledger.
- **Series cast:** characters, multi-angle sheets, wardrobe, and voices belong to the project. Every episode in a season reuses them. A new episode does not invent a second version of an approved character. The fact ledger carries from one episode to the next, and a season has a declared boundary so the story does not run on without an ending.
- **Favorites:** the organization can favorite characters, scenes, props, and prompt packs and reuse them across projects. The project asset list remains the cast of the project in production.
- **Video production:** storyboard breakdown, shot list, prompt, `@Name` reference images, first and last frames, extra reference images, video, and audio, preview, history, and one main take per shot. Each shot stores camera side, screen direction, and who is looking at whom. A reverse pair that fails that check is rejected with a reason and is not sent to MuAPI. Generation is still, then a short motion test on the draft model, then the full duration. The draft and final models are chosen from stored MuAPI invoices, and a model that would sell below cost is not offered. Batch generation confirms cost first. Failed shots retry from the approved still, alone. A concurrency cap stops one batch from emptying the account. The cap is set from measured batch sizes.
- **Dialogue:** one cast voice per character, chosen once. Each spoken line is its own stem, with the listener silent. Lip-sync is a later pass on one face box for that line. A profile, a covered mouth, or two mouths moving fails the shot. An episode whose script has spoken lines cannot be marked done without this pass. Extra reference audio does not become a second speaker on that stem.
- **Prompt packs:** the organization can edit its own prompt packs. They are organization rows. They are not shared files and they are not Huobao skill files.
- **Export:** select shots that have a passed video, stitch them with ffmpeg on Modal, normalize grade and loudness, duck a scored music bed and discrete sound effects under the dialogue, play and download the film, and mark the episode done. Dialogue audio comes from the stems. Music and sound effects are mixed at the merge, not under the lip-sync stem. On-screen text is rendered by the app.
- **Jobs:** every image, video, voice stem, lip-sync, and merge is a task the customer can reopen. Refresh restores in-progress, rejected, and failed states.
- **Credits:** balance in the top bar, a ledger entry per MuAPI charge, and a block when the balance cannot cover the confirm dialog. Credit packs are bought with Paystack. The credit price for a job stays above that job’s MuAPI `amount_usd`. Sandbox credits cover generation tests before the first live Paystack charge.

### Out of Scope for MVP

- Desktop or mobile apps, and any copy of the Huobao Drama source, prompts, or skill files.
- A second model vendor. MuAPI only.
- Customer-supplied provider keys, storage-path settings, and in-app software updates.
- Interface languages other than English.
- Generated on-screen text and model-burned subtitles. Titles and captions are rendered.
- Stripe. Purchases use Paystack.

### MVP Success Criteria

One organization member can buy a credit pack with Paystack, then go from an empty account to a downloaded season in the English studio. A later episode reuses the approved cast and the facts still in force. The member can favorite an asset and use it in another project. The script was locked before the first image. Every shot on the timeline passed the direction check and can carry first and last frames plus extra references. Every spoken line has one stem and one synced face. The merge includes the ducked score and the sound effects. Every paid call has a stored MuAPI cost, the credit charged is higher than that cost, and every continuity reject has none. Later stages are on the rail from the first interface build, even while their generation is still being wired.

## Post-MVP Vision

### Expansion Opportunities

More interface languages. Seat-based plans beside the credit wallet. Higher-resolution defaults once margin on the final tier is known.

## Technical Considerations

### Platform Requirements

- **Target Platforms:** Web application only.
- **Browser/OS Support:** Current Chrome, Edge, Safari, and Firefox on desktop. The studio is a wide three-column workbench, so a phone layout is not a goal.
- **Performance Requirements:** Editors autosave. Lists show ready/total counts. Long jobs update from the task row rather than holding the browser request open.

### Technology Preferences

- **Frontend:** Next.js, TypeScript, and Tailwind on Vercel.
- **Backend:** Next.js for the product API. Modal for generation steps and ffmpeg. Python on Modal, called from the server with the Modal JavaScript SDK.
- **Database:** Supabase Postgres, Auth, and Storage, with row-level security.
- **Hosting/Infrastructure:** Vercel for the web app. Supabase for data and files. Modal for compute. MuAPI for text, image, video, and audio models. Paystack for credit-pack purchases.

### Architecture Considerations

- **Repository Structure:** The DramaBox app is new code in this project. `docs/reference/huobao-drama/` is a reference clone and is not imported.
- **Service Architecture:** The browser talks only to the DramaBox app. The app writes job state to Supabase and starts Modal. Modal calls MuAPI, copies outputs into Supabase Storage, and updates the job. One function per stage. Approval waits are status changes, not idle containers.
- **Integration Requirements:** MuAPI submit-and-poll or webhook, with `cost.amount_usd` stored on the job. Paystack checkout and webhooks credit the organization ledger. Paystack secret keys stay on the server. A MuAPI sandbox key is used for generation tests. Live Paystack charges start once a real MuAPI cost is being stored.
- **Security/Compliance:** Provider secrets stay on the server. Members see only their organization’s rows and files. Paid use of the Huobao Drama codebase is not permitted under its CC BY-NC-SA 4.0 license.

## Constraints & Assumptions

### Constraints

- **Budget:** Not set. Video API cost is the dominant operating cost.
- **Timeline:** Not set. The build order is the studio shell, then rewrite and the fact ledger, a season with a project-level cast and multi-angle sheets, storyboard with the direction check, first and last frames and extra references, stills and the motion test, full shots, dialogue stems and lip-sync, scored merge with sound effects, favorites and prompt packs, then Paystack credit packs and the concurrency cap.
- **Resources:** The product owner is directing. Implementation has not started. A Supabase project, a Vercel project, and a MuAPI sandbox key are required before generation can be tested.
- **Technical:** Vercel functions are the wrong place for ffmpeg and for waiting on video renders. Huobao Drama cannot be renamed and sold.

### Key Assumptions

- Creators will accept an English-only studio for the first release.
- One reference photo does not hold a character. An approved multi-angle sheet, then image-to-video from a still that used that sheet, is the consistency method for the first release.
- A spoken line needs its own voice stem and a separate lip-sync pass on one face. That pass is part of delivering an episode, not a later upgrade.
- A platform-owned MuAPI key, resold as Paystack credit packs, is the right commercial model. The pack price stays above provider cost.
- The studio shell should exist in full before every generation step is wired.
- MuAPI’s catalog includes a chat model suitable for script rewriting, plus image, video, voice, and lip-sync models that can be called as separate steps. If a step has no model, that step needs a separate decision before the episode can be marked done.

## Risks & Open Questions

### Key Risks

- **License:** Shipping Huobao Drama code, prompts, or skill files in a paid product is outside CC BY-NC-SA 4.0. Impact: the app must stay original.
- **Video cost:** A batch can spend more than a customer expects, or more than the credit price covers. Impact: margin loss or a surprise bill. The confirm dialog, the balance check, the concurrency cap, and the rule that credit price stays above `amount_usd` are the controls.
- **Provider change:** MuAPI model ids, prices, and uptime can move. Impact: the router table and the ledger have to track the live `amount_usd`, not a copied price list.
- **Delivery failure:** A provider can finish a clip that never reaches storage. Impact: a second submit double-charges the customer unless recovery is the default.
- **Quality gap:** Rebuilding the studio without the original interface code can miss the empty states, guards, and task recovery. Impact: the product feels unfinished even when generation works. `docs/studio-experience.md` is the interface checklist. The quality requirements in this brief are the generation checklist.
- **Model limits:** Hands, tongues, profile mouths, and identity still fail on current video models. Impact: shipping those takes would repeat the complaints in the failure analysis. The control is to fail the take and keep the approved still.
- **Filter inconsistency:** A fictional conflict can be blocked on one model and allowed on another. Impact: a scene the script needs never generates, or a disallowed scene does. The control is one written policy, a shown reason, and no promise that limits are gone.

### Open Questions

- Which Paystack credit-pack sizes go on sale first? Seat plans stay out of the MVP.
- Who is the first paying customer, and which episode length are they trying to finish?
- Which MuAPI chat model is the default for rewrite, and which image and video models are the draft and final defaults?
- Which MuAPI voice and lip-sync models are the draft and final defaults for the dialogue pass?
- What are the budget and the date of the first real MuAPI spend?

### Areas Needing Further Research

- MuAPI model ids, limits, and webhook host for image, video, and chat, confirmed with a sandbox key.
- Modal function shape for a short text call and, later, for ffmpeg.
- A first-pass Paystack credit price against a sample of MuAPI `amount_usd` values for one episode, high enough that every offered job sells above cost.

## Appendices

### A. Research Summary

Huobao Drama was reviewed as a product, not as code to reuse. It is a single-user Nuxt, Hono, SQLite, and Electron app licensed CC BY-NC-SA 4.0. Its English studio path is the customer experience DramaBox will rebuild: launcher, project, episode studio, assets, three-column video production, and merge. That review is written up in `docs/studio-experience.md`. The decision log is `docs/brainstorming-session-results.md`.

`docs/reference/huobao-drama/` supplies the studio path and the production fields worth keeping: project library, episode bindings, separate extraction, storyboard grammar, references, takes, and ordered merge. `docs/ai-drama-failure-analysis.md` is binding on this brief and is the reason those fields are checked before money is spent. The comparison is written in `docs/studio-experience.md`. Viewers in the only counted audience set left over endings, padding, tropes, and plot logic far more often than over render quality. Makers reported identity drift, missed eyelines, the wrong mouth, per-shot audio, and credit burn from retries. The quality requirements below are how development applies that record.

### B. Stakeholder Input

The owner set these decisions in this session: original software, the Huobao pipeline as the product to match, English UI, Next.js, TypeScript, Tailwind, Supabase, and Vercel, no desktop or mobile app, paid SaaS, Modal for pipeline and ffmpeg, and MuAPI as the only model vendor. Renoise was considered and removed. Purchases use Paystack, not Stripe. First and last frames, extra reference media, scored background music, discrete sound effects, organization prompt packs, a favorites library, the concurrency cap, a season with shared characters and a continuing fact ledger, invoice-tuned model choice, and a credit price above provider cost are in the MVP. Phase 2 and the long-term vision are not deferred.

### C. References

- `docs/studio-experience.md`
- `docs/brainstorming-session-results.md`
- `docs/ai-drama-failure-analysis.md`
- [MuAPI documentation](https://muapi.ai/docs/introduction)
- [MuAPI API reference](https://muapi.ai/docs/api-reference)
- [Modal functions](https://modal.com/docs/guide/functions)

## Quality requirements

These requirements come from `docs/ai-drama-failure-analysis.md`. They apply to the PRD, the data model, and every generation stage. A prompt is a view of the stored shot. It is not the place the facts live.

### Script and storyboard

- Each episode stores a fact ledger: who wants what, what they wear, what they hold, and which earlier events are still true. The rewriter may not contradict a saved fact. Semantic similarity is not the memory.
- A person locks the script before any image job. A beat that repeats the previous reversal mechanism is flagged before that lock.
- Each shot stores shot type, camera angle, camera movement, the axis, the camera side, the screen direction, and the look target. A reverse shot where both faces look the same way is rejected unless the ledger says they are looking at a third thing. The frame is never mirrored to fix the look.
- A sound note on a shot is direction for the mix. It is not sent to the video model.
- A rejected shot shows the reason and stays on the list as blocked. It does not become a video job.

### Faces and bodies

- Each character has an approved multi-angle sheet, at least a front view and one other angle, and every further approved angle stays attached. A shot video is image-to-video from a still that used that sheet. Distinct roles keep distinct sheets.
- Extraction reuses a project character, scene, or prop instead of creating a near-duplicate. A prop is kept only when it changes the plot. An episode binds a subset of the project library.
- Wardrobe and props on the still must match the ledger. A mismatch blocks the motion test.
- A merged body or a broken hand fails the take. The approved still stays. The next try starts from that still. There is no in-clip hand repair.

### Dialogue

- Each character has one cast voice for the episode. Each line is one audio stem. The listener is silent on that stem. Pace and emotion are directed on the stem before any mouth is animated.
- Lip-sync runs after the picture, on one face box for that line. Music is not mixed under the stem. A profile, a covered mouth, or a second mouth moving fails the shot.
- Model audio that arrived inside the video clip is discarded. The merge uses the stems and one shared room bed.

### Assembly, format, and spend

- The project aspect ratio is fixed before the first still. 9:16 is framed at generation, not cropped from 16:9 afterwards.
- Ffmpeg normalizes grade and loudness across the selected shots. A scored music bed and discrete sound effects are ducked under the dialogue stems at the merge. Titles and captions are rendered by the app.
- A shot may set a first frame and a last frame, and may attach extra reference images, video, and audio. Those references have to match the locked sheet and the fact ledger. Extra audio is not a second speaker.
- Spend order for a shot is still, then a short motion test on the draft model, then the full duration on the chosen tier. The confirm dialog shows the cost of the step about to run.
- A continuity reject creates no MuAPI video charge. A provider file that does not reach Storage is recovered before a second submit is offered.
- Fictional conflict is allowed under one written policy. Graphic and disallowed material stays blocked. The customer sees the reason. The product does not advertise the removal of safety limits.

### Tenant state

- Every production row and file is scoped to the organization. The shot row holds identity, wardrobe, axis, speaker, and face box. The next stage reads that row. A teammate refresh shows the same locks, rejects, and jobs.

## Next Steps

### Immediate Actions

1. Review this brief and mark any section that should change.
2. Create the Supabase project, the Vercel project, and a MuAPI sandbox key.
3. Scaffold the English studio shell with organizations and an empty project list.
4. Wire script rewrite through Modal and MuAPI, and store the cost on the job.
5. Hand this brief to PRD generation and write the PRD section by section. The quality requirements are in scope for that PRD. They are not optional reading.

### PM Handoff

This Project Brief provides the full context for DramaBox, including the quality requirements taken from the failure analysis. Please start in PRD Generation Mode, review the brief thoroughly to work with the user to create the PRD section by section as the template indicates, asking for any necessary clarification or suggesting improvements. A storyboard, video, dialogue, or merge story that skips a gate in the quality requirements is incomplete.
