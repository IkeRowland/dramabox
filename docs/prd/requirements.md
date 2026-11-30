# Requirements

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
