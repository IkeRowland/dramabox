# DramaBox studio experience

DramaBox matches Huobao’s English customer journey and screen structure. The interface copy, components, and source are original. The screenshots in `docs/reference/huobao-drama/docs/screenshots` are the Chinese UI; the English product is the same layout with English labels.

The app is a dark production studio. Light, dark, and system theme stay available. One episode is produced in place. The customer always knows which stage they are in, what is blocking the next stage, and what a long job is doing.

## Shell

**Project launcher.** Top bar: wordmark, Projects, Settings, theme, language. Headline, one-line promise, and counts for projects, active work, and visual styles. Search, status filters (All, Not started, In progress, Completed), sort by recent update or name. An orange New Project action. Project cards show a 16:9 cover, status, title, style, aspect ratio, and counts of characters, scenes, and episodes. Clicking the status cycles it. Empty state asks for the first project.

**New project.** Name, optional genre, optional logline, visual style, and aspect ratio. The ratio is fixed after creation and applies to every still and video in the project. The style is one of the organization's presets. Its English prompt fragment is prepended to character, scene, and prop images. The organization can add, edit, reorder, and retire presets. Preset text is original. It is not copied from the reference.

**Project page.** Back to the launcher. Counts and Add Episode. Two tabs: Episodes and Asset Library. Each episode card shows status, resolution, whether the script is ready, and whether a film has been merged. Primary action is Open Studio. Resolution can be changed on the card. The asset library lists characters, scenes, and props for the whole project and can generate images without entering a single episode.

**Studio.** Persistent left rail, a top bar, and one work surface.

Top bar, left to right: back to the project, episode title, character and shot counts, text model, image model, video model, resolution, tasks, and the current primary action (Start Production or Continue). Model controls choose among DramaBox tiers and MuAPI models. They do not ask the customer for an API key.

Left rail, three groups:

1. Script: Raw content, AI rewrite
2. Production: Asset production, Video production
3. Export: Merge and export

Each row shows pending, active, or done. A four-step progress line repeats the same journey: Script, Asset production, Video production, Export. Any step can be opened. A step that is not ready explains why and offers one way back. The rail can collapse. Refresh reloads the episode without losing the customer’s place.

A tasks drawer lists every image, video, and merge job for the episode, newest first, with duration and failure reason.

## The path

### 1. Raw content

A full-height editor. Placeholder invites a novel, outline, or shot notes. Character count and a saved state. The only forward action is to rewrite. The customer can also skip rewrite, which copies the raw text forward and says so.

### 2. AI rewrite

Empty state: one sentence of what the rewrite will do, and Start Rewrite. While it runs, the page shows a single progress state and does not allow a second submit. The result is an editable shooting script. Rewrite again is available. Saving runs the banned-word pass: known replacements are applied, and other banned words are sent back for a rephrase.

Done means a script exists. Asset production stays closed until then.

### 3. Asset production

Toolbar shows ready/total and separate actions: extract characters, scenes, or props, re-extract, and batch-generate each kind. Extraction of the three kinds can run together, and each kind is its own job. A refresh does not lose a running extraction. Empty state has one primary action, Start Extraction.

Extraction binds the episode to a subset of the project library. A character, scene, or prop that already exists in the project, including a near-name or an alias, is reused. It is not created again. A prop is extracted only when it changes the plot. Set dressing and ordinary objects stay out. The member can unbind an asset from this episode without deleting it from the project.

Each asset is a card with a portrait or still, and a state of pending, generating, or ready. The customer can generate, regenerate, or upload. Opening a card shows the facts the image depends on:

- Character: role, persona, appearance, styling. The image prompt is a turnaround. Ready requires an approved front view and at least one other angle. Further approved angles stay on the sheet and are sent with later shots.
- Scene: location, time, description, lighting. The image prompt is a fixed view with foreground, midground, and background.
- Prop: type and object appearance only. The image prompt is a white-background product shot.

The final prompt is editable. If the customer changes the source facts and saves, the final prompt is cleared and rebuilt on the next generation. A character can also carry a short voice sample (about 2–5 seconds, 15 seconds total across the shot).

Assets can be added by hand, not only by extraction. Deleting one removes it from every episode in the project.

Done means every extracted character, scene, and prop has an image.

### 4. Video production

This is the dense screen. Three columns.

**Shot list.** Storyboard breakdown creates the shots from the script plus the bound characters and scenes. The list shows shot number, a short description, duration, whether a video exists, and reference counts. Filters: all, missing video, failed. Metrics for generating, done, and failed. Batch video prompts, and batch videos. Batch videos opens a confirm dialog with shot count, total duration, model, and resolution before anything is spent. Failed shots can be retried without touching the ones that succeeded. Select without video is a first-class action.

**Center.** The selected shot’s description, atmosphere, shot type, camera angle, camera movement, screen direction, and video prompt, plus the reference tray. A sound note on the shot is a cue for the merge. It is not sent to the video model. References are the characters, scenes, and props bound to this episode. A reference with no image is visibly not usable and links back to asset production. `@Name` attaches that asset’s image. `#Name` attaches that character’s voice and is written on the spoken line. The customer can also upload a few extra reference images, videos, and audio clips. Reference audio requires at least one image or video.

**Player and inspector.** Preview, download, and a history strip. One take is the main video. The inspector shows duration, the resolved model, resolution, and duration, and the bound references. Generate is the primary button. Changing duration saves immediately and is what batch generation uses.

If a provider accepts the job but the file fails to land, the UI offers recover, not a silent second charge. Generate again asks for confirmation because it spends again. A moderation failure tells the customer to change model and retry.

Done means every shot has a main video.

### 5. Merge and export

Two regions. A film list of previous merges, each playable and downloadable. A grid of shot cards: thumbnail, number, duration, one line of description. Generated shots can be selected. Empty shots stay visible and cannot be merged. Actions: select all generated, clear, merge selected. While ffmpeg runs, the new film card shows merging, then becomes playable. If a selected file is missing, the merge names that shot and does not start. The finished film also offers a caption file built from the spoken lines. A poster from the film becomes the project cover when the member has not chosen one. Mark done is manual and can be undone. The rail treats export as waiting until a merge exists or the episode is marked done.

## Quality bar

These are the behaviors that make the studio feel finished. DramaBox keeps them.

- One primary action on every empty state.
- Long work has a visible running state, a tasks entry, and a toast when it finishes or fails.
- Counts are always ready/total, never a spinner with no denominator.
- Batch spend is confirmed with model, resolution, shot count, and duration.
- A failed delivery is recovered before a new generation is offered.
- The customer can leave and come back. Refresh restores generating and failed from the job row.
- The next stage says exactly what is missing and links back.
- Editors autosave. Destructive actions name the object and say what else is removed.
- Reference images that are not ready are shown as blocked, with a link to generate them.

## What changes for DramaBox

The studio structure stays. These Huobao settings exist because the app is a local, single-user tool. They are not part of the DramaBox customer experience.

| Huobao | DramaBox |
| --- | --- |
| Settings for API keys, base URLs, and provider tests | DramaBox holds the MuAPI key. The top bar only chooses a model. |
| Storage folder and migration | Supabase Storage. No path picker. |
| About and in-app updates | The web app updates with the deployment. |
| Per-user provider locked onto the episode | The episode locks the chosen model tier and resolution. |
| “Model not configured” banner | Credit balance, and a block when the balance cannot cover the confirm dialog. |
| Desktop tour that starts in Settings | A short English guide that starts at New Project. |

English is the interface language for the first release. Generated script language follows that. Organization, members, and billing live in Settings beside theme, style presets, and banned words.

## Kept from the reference

These behaviors are the part of Huobao Drama worth rebuilding. The implementation, copy, and prompts are original.

- The same path: raw text, rewrite, extract, storyboard, shot video, merge.
- A project library, with each episode binding only the characters, scenes, and props it uses.
- Separate extraction for the three kinds, with reuse instead of a second row for the same name.
- Storyboard fields a director can edit: shot type, angle, movement, duration, atmosphere, first frame, and last frame.
- `@Name` for an image and `#Name` for a voice. Extra references on the shot.
- One main take, a history strip, batch confirm, and retry of failed shots only.
- Style presets, episode resolution, a task list, and a project cover.
- Merge of selected shots in shot order.

## Improved because of the failure research

The reference is a strong studio and a weak continuity system. DramaBox keeps the studio and replaces the parts the public record shows breaking.

| Reference behavior | DramaBox |
| --- | --- |
| One character image | An approved multi-angle sheet, then a shot still, then a short motion test, then the full shot |
| Extraction status kept in process memory | A job row. Refresh and a server restart still show it |
| Storyboard has no stored screen direction | Camera side, screen direction, and look target are stored. A bad reverse is blocked before any video charge |
| Per-shot music prompt can ride along with the video | The sound note is mix direction. The video model does not receive it. Model audio inside the clip is discarded |
| Episode merge concatenates the clips | The merge matches grade and loudness, ducks music and effects under the stems, and renders captions |
| A lost local file fails inside ffmpeg | The missing shot is named, and a provider file that never landed is recovered before a second charge |
| Shared character delete is immediate | Delete of a project asset is reversible until the member purges it |

## Build consequence

The first interface increment is this shell in English: launcher, project, episode list, studio rail, and the five work surfaces. Later stages render their real empty and blocked states. They are not added as new navigation later. Generation is wired in the same order as the path: rewrite, assets, storyboard and video, then merge.
