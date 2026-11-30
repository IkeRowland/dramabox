# DramaBox Product Requirements Document (PRD)

## Goals and Background Context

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

## Requirements

### Functional

- FR1: A person can create an account, sign in, sign out, and belong to one organization. The organization owner can invite a member and remove a member.
- FR2: A member sees only that organization's projects, seasons, episodes, assets, jobs, files, and credit ledger.
- FR3: A member can create a project with a name, a visual style, and an aspect ratio of 16:9 or 9:16. The aspect ratio cannot be changed after creation and applies to every still and video in the project.
- FR4: A project contains one or more seasons. A season contains ordered episodes and a declared boundary the member can set, so the story has an ending.
- FR5: The studio shell matches `docs/studio-experience.md`: launcher, project page, episode list, left rail, and the five work surfaces. A stage that is not ready explains what is missing and links back. Empty states have one primary action.
- FR6: The member can paste raw text, save it, and skip rewrite. Skip rewrite copies the raw text forward and says so.
- FR7: AI rewrite runs as a job through the DramaBox server and MuAPI. The result is an editable shooting script. A second rewrite cannot start while one is running.
- FR8: Saving a script applies the organization's banned-word list. Known replacements are applied. Other banned words are returned for a rephrase.
- FR9: Each episode stores a fact ledger: who wants what, what they wear, what they hold, and which earlier events are still true. The rewriter must not contradict a saved fact. Searching similar paragraphs is not the memory.
- FR10: Facts that are still true carry into the next episode of the season. A new episode does not start with an empty memory of the season.
- FR11: A member locks the script before any image job. Images stay blocked until that lock. A beat that repeats the previous reversal mechanism is flagged before the lock.
- FR12: The organization can edit prompt packs stored as organization rows. Rewrite and later prompt building read those rows. Packs are not shared files and are not copies of Huobao skill files.
- FR13: From a locked script, the member can extract characters, scenes, and props into the project library, edit them, and add them by hand. Extraction of each kind is its own job and survives a refresh. A name or near-name that already exists in the project is bound, not created again. A prop is extracted only when it changes the plot.
- FR14: Characters, multi-angle sheets, wardrobe, and voices belong to the project. An episode binds a subset of that library. A new episode must not create a second identity for an approved character. Deleting a project asset is reversible until the member purges it.
- FR15: Each character image is an approved multi-angle sheet with at least a front view and one other angle. Further approved angles stay on the sheet and travel with later shots. Scene images state location, time, and lighting. Prop images show the object alone. Prompts are rebuilt from saved facts when those facts change. Prompt text is original and is not taken from the reference skills.
- FR16: The member can generate or upload stills, and can batch characters, scenes, and props. A reference with no image is visibly blocked and links to asset production.
- FR17: The member can favorite a character, scene, prop, or prompt pack and reuse that favorite in another project of the same organization. The project asset list remains the cast of the project in production.
- FR18: Storyboard breakdown creates an ordered shot list from the locked script and the assets bound to the episode. Each shot stores description, duration, atmosphere, shot type, camera angle, camera movement, camera side, screen direction, look target, and a sound note. The sound note is mix direction and is not included in the video-model request.
- FR19: A reverse pair where both faces look the same way is rejected unless the ledger says they are looking at a third thing. The rejected shot shows the reason, stays on the list as blocked, and creates no video job. The product never offers to mirror the frame.
- FR20: A shot may set a first frame and a last frame and may attach extra reference images, video, and audio. Those references must match the approved sheet and the fact ledger. Extra audio is not a second speaker.
- FR21: `@Name` attaches that asset's image. `#Name` attaches that character's one cast voice and is written on the spoken line.
- FR22: Spend order for a shot is an approved still, then a short motion test on the draft model, then the full duration on the chosen tier. The full duration cannot start before the motion test is accepted.
- FR23: A wardrobe or prop mismatch, a merged body, or a broken hand fails the take. The approved still is kept. The next try starts from that still. There is no control that repairs a hand inside the clip.
- FR24: Before a paid batch, the member sees shot count, duration, model, resolution, and credit cost, and must confirm. The action is blocked when the balance cannot cover it or the concurrency cap would be exceeded.
- FR25: Draft and final models are chosen from stored MuAPI invoices. A model whose recorded cost would sell below the credit price is not offered.
- FR26: Each generation job stores MuAPI `amount_usd`, the DramaBox credit charge, status, and the output location. Refresh restores in-progress, rejected, and failed jobs. A provider success that misses storage is recovered before a second submit is offered. A failed shot can be retried alone.
- FR27: Each character has one cast voice for the project. Each spoken line is one audio stem with the listener silent. Pace and emotion are directed on the stem before any mouth is animated.
- FR28: Lip-sync runs after the picture, on one face box for that line. A profile, a covered mouth, or a second moving mouth fails the shot. Music and sound effects are not mixed under the stem.
- FR29: Audio that arrives inside a generated video clip is discarded. The merge uses the dialogue stems, one shared room bed, a ducked music score, and discrete sound effects.
- FR30: An episode whose script has spoken lines cannot be marked done until every spoken line has a stem and a passed lip-sync.
- FR31: The member can select shots that have a passed main video, stitch them in shot order, play the film, download it, and mark the episode done. Mark done can be undone. Shots without a passed video are visible and cannot be selected. A selected file that is missing from storage stops the merge and names that shot.
- FR32: The merge normalizes grade and loudness across shots and ducks the score and effects under the stems. Titles and captions are rendered by DramaBox, not generated inside the picture. The member can download a caption file built from the spoken lines. A poster from the film can become the project cover.
- FR33: 9:16 projects are framed at generation. A 16:9 frame is not cropped into 9:16 after the fact.
- FR34: The organization owner can buy a credit pack with Paystack. A successful payment credits the organization ledger once. The top bar shows the balance. The owner can read a history of charges and purchases.
- FR35: The credit amount charged for a job is greater than that job's MuAPI `amount_usd`. A job that would sell at or below cost is refused.
- FR36: Sandbox credits can fund generation tests before the first live Paystack charge. Sandbox credits are labeled as sandbox.
- FR37: A concurrency cap limits how many paid jobs an organization can run at once. The cap is an organization setting. The initial number is set from measured batch sizes before live billing, and the owner can tighten it.
- FR38: Fictional dramatic conflict is allowed under one written policy. Graphic and disallowed material stays blocked. The member sees the reason. The product does not claim that safety limits have been removed.
- FR39: The member never sees or enters a MuAPI key, a Paystack secret, a storage path, or an in-app software update.
- FR40: Visual style is an English prompt fragment owned by the organization and prepended to image prompts. The organization can keep several presets, reorder them, and retire one. Preset wording is written for DramaBox. The member can choose DramaBox draft and final tiers in the top bar. The control does not ask for a provider key.
- FR41: A project stores an optional genre and logline. The launcher card shows a cover, the style, the aspect ratio, and counts. The cover is a member-chosen still or a poster from the latest film.
- FR42: Each episode stores a resolution. The member can change it on the episode card before a shot is generated. A change does not rewrite shots that already have a main video.

### Non Functional

- NFR1: The web app is Next.js, TypeScript, and Tailwind, hosted on Vercel. There is no desktop or mobile app.
- NFR2: Supabase provides Postgres, Auth, Storage, and row-level security. Modal runs generation steps and ffmpeg. MuAPI is the only model vendor. Paystack is the only payment vendor.
- NFR3: The browser talks only to the DramaBox app. Provider secrets stay on the server. A container is not held open while a video provider renders. Job state lives in Postgres.
- NFR4: Editors autosave. Lists show ready/total counts. Long jobs update from the task row. The browser request that started a job returns without waiting for the render.
- NFR5: Supported browsers are current Chrome, Edge, Safari, and Firefox on desktop. A phone layout is not a goal. The studio is a wide three-column workbench.
- NFR6: The interface language is English. Generated script language follows the project language, which is English for this release.
- NFR7: Organization files are private to that organization. A member of another organization cannot read them by guessing a URL.
- NFR8: Paid use of the Huobao Drama source, prompts, or skill files is prohibited.
- NFR9: A continuity reject, a policy block, and a failed balance check create no MuAPI video charge.
- NFR10: Paystack webhooks are verified. Replaying a successful payment does not credit the ledger twice.
- NFR11: Interactive pages show a usable state within a normal desktop broadband load. Generation time is shown as job progress, not as a page-load budget.
- NFR12: Automated tests cover auth boundaries, ledger math, continuity rejection, and idempotent payment credit. Provider calls used in tests are sandbox or fakes. A manual pass covers the studio path before a live Paystack charge.
- NFR13: The product does not promise that every generated face, hand, or mouth is correct. The requirement is that a bad take does not reach the timeline, is not billed twice, and does not erase the approved still.
- NFR14: Accessibility target for the studio controls is WCAG 2.2 AA for text, names, focus, and contrast on the workbench. A phone reflow is out of scope.

## User Interface Design Goals

### Overall UX Vision

DramaBox is a dark production studio in English. The member always knows the stage, what blocks the next stage, and what a running job is doing. The structure follows `docs/studio-experience.md`: launcher, project, episode studio, assets, three-column video production, and merge. Copy and components are original. Light, dark, and system theme remain available.

### Key Interaction Paradigms

- One primary action on an empty state.
- The next stage names the missing item and links to it.
- Batch spend is confirmed with model, resolution, shot count, duration, and credit cost.
- A continuity or policy failure is a visible blocked row with a reason, not a toast that disappears.
- Recover is offered before generate-again when a finished provider file did not land. Generate-again states that it spends again.
- Refresh restores the member's place and the job states.
- Destructive actions name the object and what else is removed.
- `@Name` and `#Name` are the reference gestures on a shot. A reference with no image or no voice is blocked.

### Core Screens and Views

- Sign in
- Project launcher
- New project
- Project page with season and episode list, and the project asset library
- Studio rail: raw content, AI rewrite, asset production, video production, merge and export
- Tasks drawer
- Settings: members, visual styles, banned words, prompt packs, favorites, credit history, concurrency cap
- Paystack checkout return
- Film player and download

### Accessibility: WCAG AA

WCAG 2.2 AA for the desktop workbench: labels, focus order, contrast, and status text that is not color alone. The three-column studio is not required to reflow to a phone.

### Branding

Dark production studio. The primary action is the same orange used for New Project in the studio spec. No Huobao name, mark, or copied illustration. Organization visual styles affect generated images, not the chrome of the app.

### Target Device and Platforms: Desktop Only

Current desktop Chrome, Edge, Safari, and Firefox. Web responsive behavior is limited to a window that can hold the three-column workbench. Mobile-only and native apps are out of scope.

## Technical Assumptions

### Repository Structure: Single repository

One application repository. The DramaBox app is new code. `docs/reference/huobao-drama/` is a reference clone and is not a dependency. This is one deployable web app, not a set of independently versioned packages.

### Service Architecture

The product API is a Next.js application on Vercel. Modal runs one function per generation stage and the ffmpeg merge. Supabase is the system of record for tenants, production state, and files. MuAPI is called only from Modal or from a server path that never exposes the key. Paystack checkout and webhooks credit the ledger. Human approval is a status change on a row. The architecture is a modular monolith plus workers, not a fleet of product microservices.

### Testing Requirements

Unit and integration tests are required. Integration tests must fake MuAPI and Paystack. The first epic establishes a local test command. End-to-end coverage is required for the critical studio path before live billing: sign in, lock a script, reject a bad reverse shot with no charge, and credit a Paystack webhook once. Visual quality of model output is judged by the product gates, not by a pixel snapshot of a generated face.

### Additional Technical Assumptions and Requests

- Draft and final model ids are configuration filled from a MuAPI sandbox catalog. Stories must not hardcode an unconfirmed model id.
- The first Paystack pack sizes and the credit-to-currency rate are open. The rule that is not open: credit charge stays above `amount_usd`.
- The first concurrency number is a conservative default until batch sizes are measured, then it is updated. The cap itself ships before the first paid video batch.
- Script text uses a MuAPI chat model if the catalog has one. If it does not, script generation stops for a product decision before images are built.
- Voice and lip-sync are separate MuAPI steps. If either model is missing, an episode with spoken lines cannot be marked done.
- Vercel functions do not run ffmpeg and do not wait on video renders.
- Storage paths are prefixed by organization id.
- The shot row is the source of truth for identity, wardrobe, axis, speaker, and face box. The prompt is a view of that row.
- A written fictional-conflict policy ships before the first video job.
- Budget, the date of the first real MuAPI spend, the first paying customer, and the target episode length remain open and do not block the shell.
- Monitoring must show failed jobs, recovered deliveries, continuity rejects, and jobs whose credit charge is not above `amount_usd`.

## Epic List

- Epic 1: Foundation and English studio shell. A member can sign in, create an organization and a project, and see the full studio with blocked stages, a job record, and a sandbox balance.
- Epic 2: Script, season memory, and prompt packs. A member can lock a shooting script whose facts carry across the season.
- Epic 3: Cast, sheets, and favorites. A project has one reusable cast, and each character has an approved multi-angle sheet.
- Epic 4: Storyboard and the direction gate. A shot list stores screen direction, and a bad reverse never becomes a video job.
- Epic 5: Stills, motion tests, and full shots. Paid picture generation follows the spend order, the confirm dialog, and the recovery rule.
- Epic 6: Dialogue and lip-sync. Each spoken line has one stem and one synced face.
- Epic 7: Merge and delivery. A member can download a film with matched grade, ducked score and effects, and rendered titles.
- Epic 8: Paystack credit packs. An owner can buy credits, and no job sells at or below provider cost.

## Epic 1 Foundation and English studio shell

A member can open DramaBox, create an organization, and stand in the English studio before any model is called. The shell includes every later stage in its empty or blocked state, plus the job row and the credit balance that every later charge will use. This epic delivers a deployable application, a test command, and tenant isolation.

### Story 1.1 Scaffold the web application

As a developer,
I want a Next.js, TypeScript, and Tailwind application with a local test command,
so that later stories run inside one deployable app.

#### Acceptance Criteria

1. The repository contains a Next.js App Router application using TypeScript and Tailwind, and it builds locally.
2. A health route returns a success response without calling MuAPI, Modal, or Paystack.
3. `npm test` runs and passes at least one test.
4. No Huobao Drama source, prompt, or skill file is imported.
5. README states the local commands for install, test, and dev, and does not contain provider secrets.

### Story 1.2 Sign in and sign out

As a creator,
I want to sign in and sign out,
so that my studio is tied to my account.

#### Acceptance Criteria

1. A person can create an account, sign in, and sign out with Supabase Auth.
2. An unauthenticated visitor who opens a project URL is sent to sign in.
3. The session survives a refresh.
4. An automated test covers the unauthenticated redirect without a live browser vendor account beyond the local Supabase test setup.

### Story 1.3 Create an organization and invite a member

As an organization owner,
I want a workspace and the ability to invite one member,
so that a team shares one studio and one bill.

#### Acceptance Criteria

1. The first signed-in user can create one organization and becomes its owner.
2. The owner can invite a member by email and remove that member.
3. Row-level security prevents a member of another organization from reading this organization's rows.
4. An automated test proves that cross-organization read is denied.
5. The owner and the member are the only roles in this release.

### Story 1.4 Create a project with a locked aspect ratio

As a creator,
I want to name a project, choose a visual style, and lock 16:9 or 9:16,
so that every later frame is composed for the delivery format.

#### Acceptance Criteria

1. New Project asks for name, visual style, and aspect ratio, then opens the project.
2. After creation, the aspect ratio is visible and cannot be edited.
3. The launcher lists the project with status, style, aspect ratio, and zero counts for characters, scenes, and episodes.
4. An empty launcher has one primary action, New Project.
5. The visual style is stored as an organization prompt fragment. It is not sent to a model in this story.

### Story 1.5 Open the studio on a season and an episode

As a creator,
I want a season, an episode list, and the studio rail,
so that I can see the whole path before any stage generates.

#### Acceptance Criteria

1. A new project starts with one season and one episode. The member can add another episode to that season.
2. The project page has Episodes and Asset Library tabs. The asset library is empty and explains that extraction comes after a locked script.
3. The studio rail shows Raw content, AI rewrite, Asset production, Video production, and Merge and export.
4. Raw content can be opened. Rewrite, assets, video, and merge show a blocked state that names the missing prerequisite and links back.
5. The top bar shows the episode title, model tier placeholders, resolution, tasks, and the credit balance. It does not ask for an API key.
6. Refresh keeps the member on the same episode.

### Story 1.6 Record jobs and sandbox credits

As an organization owner,
I want every future generation to have a job row and a sandbox balance,
so that later stages can charge, block, and recover without inventing billing twice.

#### Acceptance Criteria

1. The data model can store a job with organization, episode, stage, status, provider cost, credit charge, and output location.
2. A new organization receives a sandbox credit balance that is labeled sandbox in the top bar.
3. The tasks drawer lists jobs for the episode, newest first, including an empty state.
4. An organization setting stores a concurrency cap. The default is greater than zero and is shown in Settings.
5. An automated test can insert a job and read it back only as a member of that organization.
6. No live Paystack charge exists in this story.

### Story 1.7 Settings for members, theme, and banned words

As an organization owner,
I want settings for members, theme, and banned words,
so that studio preferences exist before the first script save.

#### Acceptance Criteria

1. Settings includes members, theme (light, dark, system), visual styles, and a banned-word list.
2. Settings does not include provider keys, a storage path, or an in-app updater.
3. Banned words can be added and removed. They are not applied to a script until Epic 2.
4. Theme choice persists for the member.

## Epic 2 Script, season memory, and prompt packs

A member can turn raw text into a locked shooting script. The episode remembers the facts that later images must obey, and the next episode inherits the facts that are still true. Prompt packs let the organization shape the rewrite without shipping Huobao's skill files. This epic delivers the first paid MuAPI text call on sandbox credits.

### Story 2.1 Edit raw content

As a creator,
I want to paste a novel, an outline, or shot notes,
so that the season starts from my story.

#### Acceptance Criteria

1. Raw content is a full-height editor with a character count and a saved state.
2. The editor autosaves.
3. The only forward action is rewrite. Skip rewrite copies the raw text into the script and tells the member it did so.
4. Asset production stays blocked until a script exists and is locked.

### Story 2.2 Run a text job and store its cost

As a creator,
I want a rewrite to run as a job that records what MuAPI charged,
so that the credit ledger is real before any image is generated.

#### Acceptance Criteria

1. Starting rewrite creates one job, shows a single progress state, and refuses a second submit while it runs.
2. The server starts the work and returns without waiting for the model to finish. The tasks drawer shows the job.
3. A completed call stores MuAPI `amount_usd` on the job and debits sandbox credits by the DramaBox price for that call.
4. The debit is greater than `amount_usd`. If the sandbox balance cannot cover it, the job does not start.
5. Tests use a fake MuAPI response. No production key is required.
6. A failed call stores the failure reason and does not debit a cost that MuAPI did not charge. If MuAPI charged and the result was lost, the job offers recovery of the text before a new debit.

### Story 2.3 Rewrite and edit the shooting script

As a creator,
I want an editable shooting script,
so that I can correct the story before anyone is drawn.

#### Acceptance Criteria

1. A successful rewrite replaces the editable script and keeps the raw text intact.
2. The member can edit the script and save.
3. Rewrite again is available after the previous job finishes and spends again only after the same balance check.
4. The script remains on the episode after a refresh.

### Story 2.4 Apply banned words on save

As an organization owner,
I want banned words enforced when a script is saved,
so that the organization's language rules survive a rewrite.

#### Acceptance Criteria

1. On save, configured replacements are applied and the member can see that they were applied.
2. A banned word with no replacement blocks the save and names the word.
3. An empty banned-word list saves without a warning.

### Story 2.5 Store the fact ledger

As a creator,
I want the episode to remember motives, wardrobe, props, and events that are still true,
so that a later rewrite cannot forget them.

#### Acceptance Criteria

1. Saving a script writes a fact ledger the member can read and edit.
2. A fact has a type of motive, wardrobe, prop, or event, the character or object it belongs to, and whether it is still true.
3. A rewrite receives the still-true facts and must not contradict them. A contradiction is shown and is not silently saved over the fact.
4. The ledger is stored rows, not a search over old paragraphs.
5. An automated test shows a rewrite payload that includes a still-true fact and a rejected contradiction. The model itself is faked.

### Story 2.6 Lock the script

As a creator,
I want to lock the script before any image,
so that picture work cannot start on a story I have not accepted.

#### Acceptance Criteria

1. Lock is an explicit action on a saved script.
2. Until lock, asset generation and storyboard breakdown stay blocked and link to the script.
3. A beat that repeats the reversal mechanism of the previous locked episode in the season is flagged. The member can edit or confirm before lock.
4. After lock, the member can unlock to edit. Unlock clears downstream image and shot approvals and says so before it happens.
5. The first episode in a season has no previous reversal to compare.

### Story 2.7 Carry facts across the season

As a creator,
I want the next episode to inherit the facts that are still true,
so that the season does not reset the plot.

#### Acceptance Criteria

1. Adding an episode copies still-true facts into that episode's ledger and marks their source episode.
2. The member can mark a fact no longer true. Later episodes do not inherit it as true.
3. The season has an editable boundary, a short statement of where the season ends. The last episode displays it.
4. An approved character is referenced, not duplicated, when the new episode is created.

### Story 2.8 Edit organization prompt packs

As an organization owner,
I want prompt packs as organization data,
so that rewrite follows our house style without a shared file or a Huobao skill.

#### Acceptance Criteria

1. The owner can create, edit, and delete a prompt pack stored on the organization.
2. The project chooses one pack. Rewrite includes that pack's text.
3. A pack cannot be read by another organization.
4. Deleting a pack does not delete scripts already saved.

## Epic 3 Cast, sheets, and favorites

The project gets one cast. Each speaking character has an approved multi-angle sheet, and scenes and props have stills that match the ledger. Favorites let the organization reuse an asset in another project. This epic delivers the pictures later video is allowed to start from.

### Story 3.1 Extract characters, scenes, and props

As a creator,
I want to extract the cast, places, and props from the locked script,
so that I do not retype them into a separate tool.

#### Acceptance Criteria

1. Extraction is available only after the script is locked.
2. The member can extract characters, scenes, and props separately or together.
3. Each extracted asset is a project row with the facts the studio spec names: character role, persona, appearance, and styling; scene location, time, description, and lighting; prop type and appearance.
4. A matching name or alias binds the existing project asset and attaches it to this episode. Scenes and props follow the same rule.
5. Props that do not change the plot are not created. The member can add one by hand if they still want it.
6. Extraction creates a job per kind, stores its cost, and debits sandbox credits under the same rules as Story 2.2. The job is still visible after a refresh.
7. The member can add an asset by hand. Delete hides it from every episode and can be undone. Purge removes it and says so before it happens.

### Story 3.2 Keep asset prompts tied to facts

As a creator,
I want the image prompt to change when I change the facts,
so that a stale prompt cannot outlive a wardrobe change.

#### Acceptance Criteria

1. Opening an asset shows its facts and the prompt built from them.
2. Saving a fact change clears the previous generated prompt and marks the still out of date.
3. The prompt includes the project's visual-style fragment.
4. The member can edit the prompt. The next generation uses the edited prompt until facts change again.

### Story 3.3 Approve a multi-angle character sheet

As a creator,
I want a sheet that shows the character from more than one angle,
so that a later close-up is the same person.

#### Acceptance Criteria

1. Generate and upload are both available for a character.
2. A character is not ready until the member approves a sheet that contains at least a front view and one other angle. Additional approved angles remain on the sheet.
3. A single portrait stays in a pending state with copy that says a sheet is required.
4. A later shot job includes every approved angle on that sheet. Tests assert the payload lists those file ids.
5. Generation is a job with stored cost, confirm-before-spend when it is part of a batch, and sandbox debit.
6. Replacing a sheet keeps the previous file in history and requires a new approval.

### Story 3.4 Generate scene and prop stills

As a creator,
I want a still for every place and prop,
so that shots can reference them.

#### Acceptance Criteria

1. A scene still is a fixed view with foreground, midground, and background described in the prompt.
2. A prop still is the object on a plain background.
3. Ready means every extracted character has an approved sheet and every extracted scene and prop has an image, or the member has removed the ones they will not use.
4. The asset library on the project page can generate these images without opening a different episode.

### Story 3.5 Batch stills with a confirm dialog

As a creator,
I want to generate a set of stills only after I see the cost,
so that a batch cannot spend the balance by surprise.

#### Acceptance Criteria

1. Batch actions exist for characters, scenes, and props.
2. The confirm dialog shows count, model tier, resolution, and credit cost.
3. Cancel spends nothing. Confirm creates one job per asset and stops when the balance would be exceeded, leaving the unstarted assets uncharged.
4. The concurrency cap blocks the batch when it would exceed the organization's running-job limit.

### Story 3.6 Reuse the cast on the next episode

As a creator,
I want the next episode to use the approved people,
so that the season does not invent a new face for the same name.

#### Acceptance Criteria

1. A new episode lists the project cast and binds the characters the member keeps. Scenes and props are bound the same way.
2. Extraction must not create a second character, scene, or prop with the same name or a near-name in the project. It binds the existing one.
3. The member can add a new character when the name is new.
4. Unbinding an asset from this episode leaves it in the project library.

### Story 3.7 Favorite an asset for another project

As a creator,
I want to favorite a character, scene, prop, or prompt pack,
so that another project in my organization can reuse it.

#### Acceptance Criteria

1. The member can mark an asset or prompt pack as a favorite and remove that mark.
2. A new project can copy a favorite into its own library. The copy is independent after the copy, including its files.
3. A favorite from another organization is not listed.
4. Favorites do not replace the project asset list.

## Epic 4 Storyboard and the direction gate

The locked script becomes a shot list a person can read. Each shot knows which way the actors look. A pair that breaks that rule is blocked before any video spend. This epic delivers a storyboard the member can approve.

### Story 4.1 Break the script into shots

As a creator,
I want a shot list from the locked script and the bound cast,
so that I can direct coverage before I pay for motion.

#### Acceptance Criteria

1. Breakdown is available only when the script is locked and every bound character and scene used by the episode has an approved image.
2. The shot list shows number, description, duration, and reference counts.
3. Breakdown is a job with stored cost and a sandbox debit.
4. The member can edit description, atmosphere, and duration. Duration saves immediately.
5. Filters include all, missing video, and failed. Missing video is the expected state in this epic.

### Story 4.2 Store camera side, screen direction, and look target

As a creator,
I want each shot to record where the camera sits and where the actor looks,
so that a reverse shot can be checked.

#### Acceptance Criteria

1. Each shot stores shot type, camera angle, camera movement, camera side of the scene axis, screen direction of each on-screen character, look target, and a sound note.
2. The member can edit those fields. They are visible in the shot inspector. The sound note is absent from the video-model payload. An automated test asserts that absence.
3. Breakdown fills them from the script. The member's later edit wins.
4. The video prompt is rebuilt from the direction fields and the bound references. Editing those fields rebuilds it. The sound note stays on the shot and is not part of that prompt.

### Story 4.3 Reject a bad reverse before any video job

As a creator,
I want a reverse pair that looks the wrong way to be blocked,
so that I do not pay for a conversation that does not read.

#### Acceptance Criteria

1. When two adjacent shots are a reverse pair and both faces look the same screen direction, both shots are marked blocked unless the ledger says they are looking at a third thing.
2. The blocked row shows the reason and a link to the direction fields.
3. Creating a video job from a blocked shot is impossible. An automated test asserts that no video job row is created.
4. The product has no control labeled or behaving as mirror-to-fix.
5. Unblocking requires a direction edit that passes the check, or an explicit member override that is stored and visible. Override still does not mirror the frame.

### Story 4.4 Attach first frame, last frame, and extra references

As a creator,
I want to pin the start and end frames and add extra references,
so that the shot is directed before motion is purchased.

#### Acceptance Criteria

1. A shot can store a first frame and a last frame chosen from approved stills or uploads that match the project aspect ratio.
2. A shot can attach extra reference images, video, and audio in addition to `@Name` and `#Name`.
3. An extra reference that contradicts the approved wardrobe or prop facts is marked blocked and cannot be included in a later video job.
4. Extra audio is stored as reference only and is not assigned as a speaker.
5. `@Name` for an asset with no image is shown as blocked and links to asset production.

## Epic 5 Stills, motion tests, and full shots

The member pays for picture only after the direction gate. The order is still, short motion test, then full duration. A bad hand or a lost file does not create a second silent charge. This epic delivers a main video per accepted shot.

### Story 5.1 Generate the shot still from the approved sheet

As a creator,
I want a still for the shot that uses the approved sheet,
so that motion starts from a face I already accepted.

#### Acceptance Criteria

1. Generate still is available only when the shot is not blocked and every bound character has an approved sheet.
2. The still job sends the sheet and the shot direction fields. Tests assert those identifiers are on the job payload. The model call is faked in tests.
3. The still uses the project aspect ratio.
4. The member approves the still before a motion test can start. A rejected still does not start a video job.
5. Cost is stored and sandbox credits are debited only after confirm.

### Story 5.2 Run a short motion test on the draft model

As a creator,
I want a few seconds of motion before I buy the full shot,
so that a bad move fails cheaply.

#### Acceptance Criteria

1. Motion test is available only from an approved still.
2. The test uses the draft tier, a duration shorter than the shot's full duration, and the approved still as the image input.
3. The member accepts or rejects the test. Reject keeps the still and does not start the full shot.
4. The confirm dialog shows the test cost before it starts.

### Story 5.3 Generate the full shot

As a creator,
I want the full duration only after the motion test looks right,
so that the long clip is the expensive step, not the first step.

#### Acceptance Criteria

1. Full generation is blocked until the motion test for that still is accepted.
2. The job uses the chosen tier, the shot duration, the approved still, and any allowed first and last frames.
3. One take is marked main. Older takes stay in a history strip and can be made main without a new charge.
4. The shot list shows whether a main video exists.

### Story 5.4 Confirm batches and enforce the concurrency cap

As an organization owner,
I want a batch to stop when the balance or the cap says stop,
so that one afternoon cannot empty the account.

#### Acceptance Criteria

1. Batch video generation confirms count, total duration, model, resolution, and credit cost.
2. If the balance covers only part of the batch, only the covered shots start, and the dialog says so before confirm.
3. Running jobs at the concurrency cap prevent new paid jobs. The member sees the cap and the current count.
4. Continuity-blocked shots are excluded from the batch and add nothing to the cost.

### Story 5.5 Choose models from stored invoices

As an organization owner,
I want draft and final models chosen from what we have actually been charged,
so that a model that loses money is not offered.

#### Acceptance Criteria

1. Settings or the server config holds a model table with MuAPI model id, tier, and the latest stored `amount_usd`.
2. The top bar lists only models whose credit price is above that stored cost. A model with no invoice yet can be offered on sandbox only, and it is labeled unpriced.
3. After a real invoice is stored, an unpriced model that would sell at or below cost disappears from the live tier list.
4. The customer never edits the provider key.

### Story 5.6 Recover a lost file and retry one shot

As a creator,
I want a finished clip that failed to land to be recovered,
so that I am not billed twice for the same take.

#### Acceptance Criteria

1. When the provider reports success and storage has no file, the job status is recoverable and the action is Recover.
2. Recover copies the existing provider file into organization storage and does not create a new MuAPI submit.
3. Generate again is a separate confirmed action that spends again.
4. Retry on a failed shot does not regenerate shots that already have a main video.
5. An automated test covers recover without a second provider submit.

### Story 5.7 Fail a broken body without losing the still

As a creator,
I want a merged body or a broken hand to fail the take,
so that the bad frame never becomes the main video.

#### Acceptance Criteria

1. The member can mark a take failed for a broken hand, a merged body, or a wardrobe mismatch.
2. That take cannot be set as the main video.
3. The approved still remains approved.
4. The next generation starts from that still and spends only after a new confirm.
5. There is no action that edits the hand inside the existing clip.

### Story 5.8 Show a policy block with a reason

As a creator,
I want a blocked dramatic prompt to tell me why,
so that I can change the shot without guessing which rule fired.

#### Acceptance Criteria

1. A written policy document in the product distinguishes allowed fictional conflict from graphic and disallowed material.
2. A provider or DramaBox policy rejection stores the reason on the job and shows it on the shot.
3. The rejection creates no additional charge beyond what the provider actually billed. If the provider did not bill, the ledger is unchanged.
4. The interface does not offer a mode that disables safety limits.

## Epic 6 Dialogue and lip-sync

Picture and speech stay separate. Each character has one voice, each line has one stem, and lip-sync moves only the speaker's mouth. An episode with spoken lines is not done until this pass passes. This epic delivers dialogue the merge is allowed to use.

### Story 6.1 Assign one voice to each character

As a creator,
I want one voice per character for the whole project,
so that the same person does not change voice between episodes.

#### Acceptance Criteria

1. Each character can have one voice selected from the available MuAPI voice options or a short uploaded sample of about 2 to 5 seconds.
2. Changing the voice requires confirmation because later stems for unapproved lines will be regenerated.
3. Already accepted stems keep their audio until the member regenerates them.
4. `#Name` on a line resolves to that character and no other.

### Story 6.2 Generate one stem per spoken line

As a creator,
I want each line as its own audio stem,
so that two people never speak on the same track.

#### Acceptance Criteria

1. The script's spoken lines are listed on the shot with the speaker.
2. Generating a line creates one stem job for that speaker. The listener is not on the stem.
3. The member can set pace and emotion on the line before generation.
4. A line with no speaker, or with two speakers, is blocked until the member assigns one speaker.
5. Cost is stored and confirmed under the same credit rules as picture jobs.
6. Tests fake the voice model and assert one speaker id on the payload.

### Story 6.3 Lip-sync only the speaker

As a creator,
I want the speaker's mouth to follow the stem,
so that the listener does not mime the line.

#### Acceptance Criteria

1. Lip-sync is a separate job after an accepted picture take and an accepted stem.
2. The job carries one face box for the speaker. Tests assert a single face target on the payload.
3. The member can accept or reject the result. Reject keeps the picture take and the stem.
4. Music, score, and sound effects are not inputs to this job.

### Story 6.4 Fail a bad mouth

As a creator,
I want profile, covered, and double-mouth results to fail,
so that a broken sync cannot be marked main.

#### Acceptance Criteria

1. The member can fail a lip-sync take for a profile face, a covered mouth, a second moving mouth, or a mouth on the wrong character.
2. A failed lip-sync cannot be the main dialogue take for that line.
3. The picture take and the stem remain available for another lip-sync confirm.
4. Model audio embedded in the picture file is not playable as the line. Playback of the line uses the stem.

### Story 6.5 Hold episode completion on spoken lines

As a creator,
I want the episode to stay open until every spoken line has passed,
so that I cannot export a conversation with a silent or double mouth.

#### Acceptance Criteria

1. If the locked script contains spoken lines, Merge stays blocked until each line has an accepted stem and an accepted lip-sync.
2. The blocked state lists the lines that are missing.
3. A script with no spoken lines does not require this epic's outputs. The episode can proceed to merge after picture approval.
4. Mark done is unavailable while spoken lines are outstanding.

## Epic 7 Merge and delivery

Accepted shots become one film. Audio comes from the stems. Music and effects sit under the dialogue. Titles are drawn by the app. This epic delivers a file the member can download.

### Story 7.1 Stitch the accepted shots

As a creator,
I want to merge the shots I select,
so that I get one film instead of a folder of clips.

#### Acceptance Criteria

1. The merge screen lists previous films and a grid of shots with thumbnail, number, duration, and one description line.
2. Only shots with a passed main video can be selected. Empty and blocked shots are visible and disabled.
3. Actions include select all eligible, clear, and merge selected.
4. Merge runs as a job and keeps shot order. If a selected file is missing, the job does not start and the message names that shot number.
5. The browser does not wait on ffmpeg. The tasks drawer shows the job.
6. When the film succeeds, a poster frame is available as the project cover.

### Story 7.2 Normalize grade and loudness

As a creator,
I want the shots to match in picture and loudness,
so that the cut does not jump because each clip was a new sample.

#### Acceptance Criteria

1. The merge applies one grade reference and one loudness target across the selected shots.
2. The member can preview the merged film before download.
3. A failed ffmpeg job shows the reason and can be retried without regenerating the shot videos.
4. Shot video files are unchanged by the merge.

### Story 7.3 Mix score, effects, and room tone under the dialogue

As a creator,
I want music and sound effects under the voices,
so that the scene has a score without burying the line.

#### Acceptance Criteria

1. The member can attach one music bed. Per-shot sound notes become effect cues at the merge. They are not sent to the video model.
2. The mix ducks the music and effects under the dialogue stems.
3. One shared room bed runs under the episode.
4. Audio that was embedded in the picture clips is not part of the mix.
5. A missing stem for a spoken line blocks the merge, repeating the Story 6.5 rule.

### Story 7.4 Render titles and captions

As a creator,
I want titles and captions drawn by the app,
so that on-screen words are readable.

#### Acceptance Criteria

1. The member can add title cards and captions with text, timing, and placement.
2. Those elements are rendered in the merge. They are not sent to the image or video model as pixels to invent.
3. Generated text inside a picture, if present, is not treated as the caption source.
4. Captions use the spoken-line text the member saved.
5. The member can download that caption track as its own file.

### Story 7.5 Download the film and mark the episode done

As a creator,
I want to download the film and mark the episode done,
so that the season can move on.

#### Acceptance Criteria

1. A finished film can be played and downloaded by a member of the organization.
2. Mark done is manual and can be undone.
3. The launcher and the episode card show the done state.
4. Another organization's member cannot download the file. An automated test covers that denial.
5. The season boundary remains visible on the last episode.

## Epic 8 Paystack credit packs

Sandbox credits carried the build. This epic lets an owner buy a real pack and keeps every live job above provider cost. This epic delivers the commercial loop.

### Story 8.1 Buy a credit pack with Paystack

As an organization owner,
I want to buy a credit pack,
so that the studio can spend real generations against a balance I paid for.

#### Acceptance Criteria

1. Settings lists at least one credit pack with its price and credit amount.
2. Checkout uses Paystack. The owner returns to DramaBox after payment.
3. The member never sees the Paystack secret key.
4. Until this story is live, generation keeps using labeled sandbox credits.
5. Pack sizes may change before launch. The story is done when one test pack can be purchased in Paystack test mode.

### Story 8.2 Credit the ledger once from the webhook

As an organization owner,
I want the balance to increase exactly once for a successful payment,
so that a retried webhook cannot mint credits.

#### Acceptance Criteria

1. A verified Paystack success webhook adds one ledger entry and increases the balance by the pack amount.
2. Replaying the same event does not add a second entry. An automated test covers the replay.
3. A failed or unverified event does not change the balance.
4. The top bar shows the purchased balance separately from any remaining sandbox balance.

### Story 8.3 Refuse a job that would sell at or below cost

As an organization owner,
I want a live job blocked when its credit price does not clear the provider cost,
so that a model price change cannot sell at a loss.

#### Acceptance Criteria

1. On a live balance, the credit charge for a job must be greater than the job's MuAPI `amount_usd` before the job starts. When the cost is only known after the call, the quoted charge uses the latest stored invoice for that model and the ledger records the actual invoice beside it.
2. If the actual invoice is greater than or equal to the credit charge, the job is flagged for the owner and that model is removed from the live tier list until the price changes.
3. Sandbox jobs may run on an unpriced model and stay labeled sandbox.
4. The owner can open a history of purchases and jobs with provider cost and credit charge on each job.

### Story 8.4 Tune the concurrency cap from real batches

As an organization owner,
I want the cap to reflect the batches we actually run,
so that the limit is tight enough to matter and loose enough to finish an episode.

#### Acceptance Criteria

1. The owner can set the concurrency cap in Settings within a range the product defines.
2. The settings page shows the largest batch size recorded for the organization.
3. Lowering the cap does not cancel jobs already running. New jobs wait or refuse, and the member is told which.
4. The default cap remains in force until the owner changes it.

## Checklist Results Report

Reviewed against `.bmad-core/checklists/pm-checklist.md` on 2026-11-30 in one pass.

### Executive Summary

- Completeness: about 86 percent. The requirements, studio, gates, and stories are specified. Pack prices, model ids, budget, and the first customer are still open by decision.
- MVP scope: Too Large for a first learning release. The owner moved the former phase-2 and long-term lists into this PRD. The document treats that as the required release, not as a suggestion to cut.
- Architecture readiness: Nearly Ready. Constraints, vendors, and data ownership are clear enough to design. The architect should not invent a second model vendor or a browser-side key.
- Critical gaps: no measured MuAPI prices yet, no Paystack pack catalog yet, and no written fictional-conflict policy text yet. None of these require a different product shape.

### Category Statuses

| Category | Status | Critical Issues |
| --- | --- | --- |
| 1. Problem Definition & Context | PASS | Impact is evidenced by the failure analysis. Several KPIs still have no numeric target. |
| 2. MVP Scope Definition | PARTIAL | Scope is explicit and includes an out-of-scope list. It is larger than a minimal first release because the owner required that. Timeline is unset. |
| 3. User Experience Requirements | PASS | Studio path, blocked states, and recovery are specified. Visual design tokens beyond the dark studio and orange action are not. |
| 4. Functional Requirements | PASS | Requirements are testable. A few model-catalog details are deferred to sandbox discovery. |
| 5. Non-Functional Requirements | PASS | Tenant isolation, secrets, billing idempotency, and test expectations are stated. No uptime percentage is promised. |
| 6. Epic & Story Structure | PASS | Eight sequential increments. Epic 1 includes app setup, auth, and a test command. |
| 7. Technical Guidance | PASS | Vendors and the monolith-plus-workers split are fixed. Model ids are intentionally not invented. |
| 8. Cross-Functional Requirements | PASS | Entities, integrations, and webhook rules are identified at product level. |
| 9. Clarity & Communication | PASS | One owner is the decision maker. Open commercial numbers are listed rather than filled in. |

### Top Issues

- BLOCKERS: None for architecture. Do not start live Paystack or a real MuAPI spend until Stories 2.2 and 8.2 have passing tests.
- HIGH: Write the fictional-conflict policy before Epic 5 implementation. Confirm a MuAPI chat model exists before Epic 2 is called done.
- MEDIUM: Set the first credit-pack price from a sample of `amount_usd` values. Set numeric KPI targets after the first sandbox episode.
- LOW: A short in-app guide from New Project can follow the shell. It is named in the studio spec and is not a separate epic.

### MVP Scope Assessment

The release is a full season studio, not a script demo. Cutting favorites, sound effects, or Paystack would contradict the owner's latest scope decision. The learning path inside the epics is still ordered: shell, script, sheets, direction gate, then paid motion. Complexity sits in continuity state and billing, not in a novel editor.

### Technical Readiness

The architect can proceed. Deep dives worth doing in the architecture: the shot-row state machine, face-box handoff to lip-sync, ffmpeg mix, Paystack idempotency, and RLS on storage. Investigation still required: MuAPI model ids for chat, image, video, voice, and lip-sync, and the webhook host.

### Recommendations

- Keep this scope unless the owner reopens it.
- Architecture next, using this PRD and the studio spec.
- Leave model ids and pack prices as configuration stories, not as guesses in the PRD.

### Final Decision

- **NEEDS REFINEMENT** only for the open commercial numbers and the policy text.
- **READY FOR ARCHITECT** on product shape, epics, and constraints. Those open numbers do not change the architecture.

## Next Steps

### UX Expert Prompt

Read `docs/prd.md` and `docs/studio-experience.md`. Produce the UX specification for the English desktop studio: launcher, project, season and episode list, rail, five work surfaces, tasks, settings, and Paystack return. Specify blocked, empty, confirm, recover, and failed states for the direction gate, the hand-fail action, the lip-sync fail action, and the credit confirm dialog. Do not import Huobao source or copy its written prompts. Desktop only. WCAG 2.2 AA for controls.

### Architect Prompt

Read `docs/prd.md`, `docs/brief.md`, and `docs/studio-experience.md`. Write the architecture for an original Next.js, TypeScript, and Tailwind app on Vercel, with Supabase Auth, Postgres, Storage, and row-level security, Modal workers for each generation stage and ffmpeg, MuAPI as the only model vendor, and Paystack as the only payment vendor. Design the organization-scoped shot row, fact ledger, season continuity, job ledger, credit charge above `amount_usd`, continuity rejection without a video call, recover-before-resubmit, and one-face lip-sync. Do not import the Huobao Drama codebase. Leave unconfirmed model ids as configuration.
