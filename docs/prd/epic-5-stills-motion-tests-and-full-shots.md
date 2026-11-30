# Epic 5 Stills, motion tests, and full shots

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
