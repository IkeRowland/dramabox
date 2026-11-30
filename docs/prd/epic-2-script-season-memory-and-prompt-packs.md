# Epic 2 Script, season memory, and prompt packs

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
