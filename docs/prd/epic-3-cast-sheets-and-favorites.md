# Epic 3 Cast, sheets, and favorites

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
