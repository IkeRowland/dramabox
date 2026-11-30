# Epic 7 Merge and delivery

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
