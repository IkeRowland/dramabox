# Epic 6 Dialogue and lip-sync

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
