# Epic 4 Storyboard and the direction gate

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
