# AI drama app failure analysis

Research window: public posts, reviews, vendor docs, and papers collected on 30 November 2026. Search used Exa through mcporter. Direct Reddit pages returned 403, so Reddit quotations are the excerpts Exa had already indexed, not a full thread scrape. There is no counted census of defect rates across LTX Studio, Higgsfield, Runway, Kaiber, Saga, Storyboarder.ai, and InVideo. Where a source publishes a number, it is cited as that source’s number. Severity below is how the failure breaks a drama, not a market share.

## 1. Landscape

These products do not do the same job.

| Product | What users actually use it for | Where the public record is thin |
| --- | --- | --- |
| Runway | Shot generation, image-to-video, extend | Heavy complaint record on credits, weak motion, morphing, lip-sync |
| Kling | Image-to-video and longer motion, often through another app’s credits | Censorship, hands, lip-sync |
| LTX Studio | Script to storyboard to timeline | Review says generation is not reliable and burns credits; shots still export to a real editor |
| Higgsfield | Single cinematic shots and character locks | One lab scored the house model 3.7/10 in September 2025. A later vendor-adjacent writeup claims a 20-photo identity lock and still reports hand failures |
| Hedra, Sync Labs | Talking heads and lip-sync | Wrong face, both faces, profile shots |
| InVideo, Kaiber, Saga, Storyboarder.ai | Mentioned by creators as options | This pass did not find a comparable complaint sample |

The baseline from people making films, not from vendor demos:

- A usable multi-minute film is a stack of 5–15 second shots, not one generation. A 9-minute piece is described as keyframes, luck, and stitching ([r/runwayml](https://www.reddit.com/r/runwayml/comments/1gxgrkz/is_it_possible_to_make_an_animated_movie_for_9/), Nov 2024).
- Identity does not survive a new angle from a single still. Creators tell each other to lock a character in stills first, then animate ([r/runwayml](https://www.reddit.com/r/runwayml/comments/1e1pmcl/how_to_create_consistent_characters_in_gen3/), Jul 2024).
- Two people talking is a known unsolved cut: faces drift, voices change, eyelines miss, continuity breaks ([r/aifilmmaking](https://www.reddit.com/r/aifilmmaking/comments/1vxqjdk/what_are_you_using_for_clean_twocharacter/), Aug 2026).
- Lip-sync that is slightly wrong ends the illusion. A Runway user compared takes with and without it and called the failure a broken fourth wall ([r/runwayml](https://www.reddit.com/r/runwayml/comments/1exvc5w/i_wonder_when_lipsynch_will_be_indistinguishable/), Aug 2024). Viewers of a viral Gen-3 clip called out a missing tongue, an unreadable mouth, and a broken hand ([r/singularity](https://www.reddit.com/r/singularity/comments/1eobi53/what_if_i_told_you_nothing_in_this_video_is_real/), Aug 2024).

Audience complaints about published microdramas are a different dataset, and they matter more for retention than render bugs. Animatic Media coded 1,868 public posts in September 2026, almost all from Reddit, and warned it is not a representative survey. Explicit quit posts were led by endings (33), padding (25), offensive content (17), repetitive tropes (17), and plot logic (16). AI render quality was 12 complaint posts and 1 quit. Source: [Animatic Media, October 2026](https://www.animaticmedia.com/the-lab/microdrama-audience-report-september-2026).

## 2. Script and storyboard

### Plot drift and tropes

Models forget their own setups. A Character.AI thread with 262 votes describes a bot dropping a hint it planted and then refusing the reveal ([r/CharacterAI](https://www.reddit.com/r/CharacterAI/comments/1kjy65k/characterai_is_horrible_at_making_plots/), May 2025). That is a chat product, not a drama studio, and it is the same failure: state that is not stored is state that will be contradicted.

Short-drama scripts collapse onto a few routines. A 2025 paper on AI screenwriting names three: hidden-identity counterattack, misunderstanding reversal, and last-second crisis rescue, and argues the training diet of hit short dramas makes the next script a copy of that shape ([Jun Dai, 2025](https://doi.org/10.54691/07ka0d18)). The DraMaze paper measured one human microdrama and found dense retrieval recalled 7 of 27 past subevents that the future plot actually needed (25.93%), while continuations reused old conflict patterns at 23.30% versus 5.56% in the original script ([Bae and Kim, 2026](https://arxiv.org/html/2610.32002)). Those figures are one experiment, not an industry rate. They match the audience complaint that padding and repeated tropes cause quits.

Pacing failures in the viewer data are structural: episodes that stall, repeat a humiliation, or end without a declared season boundary. A generator that only optimizes “more twist” produces the routines the paper describes.

### Storyboard versus script

LTX can turn a scene into shots, and TechRadar’s August 2025 review says that is the useful part, with the caveat that results often need another paid try and that serious finishing still happens in a normal editor ([TechRadar](https://www.techradar.com/pro/software-services/ltx-studio-ai-video-production-review)). Automatic breakdown without a locked scene geography produces generic coverage.

The 180-degree failure is specific. If two people face each other, cameras belong on one side of the line between them, so one looks screen-right and the other screen-left. Practitioner writeups in 2026 show generated reverse shots where both faces look the same way, or the second close-up copies the background that belongs behind the other person ([LocalBanana](https://www.localbanana.io/blog/ai-storyboard-screen-direction-guide), [Oakgen](https://oakgen.ai/blog/ai-shot-reverse-shot-eyelines)). A pretty portrait can still be the wrong shot. Mirroring the frame to fix the look also flips clothes, hands, and signs.

## 3. Faces, blocking, and shared frames

Identity drift is what happens when a model has one photograph and is asked for a new angle. It invents the unseen side of the face. Creators report jaw, cheek, hair, and age changing between a wide shot and a close-up, and they report burning days of credits on prompt text that does not hold. A Higgsfield-aligned case study claims about $420 and 350 discarded clips on a 12-angle commercial before a 20-photo identity set; treat the dollar figure as that author’s account, not an audit. The geometric claim matches what Runway users already say: one reference image is not a character.

Curious Refuge’s September 2025 lab pass on Higgsfield’s house model scored temporal consistency 3.4/10 and motion 3.6/10. Gestures warp, loops break, and motion often looks slowed. That is one lab and one model.

Shared frames fail in three ways that dialogue cannot survive:

- Eyelines do not meet, so the cut does not read as a conversation. This is the complaint in the August 2026 two-character thread.
- Two bodies merge, or hands fuse into a prop. The same Higgsfield writeup says faces held while fingers merged into a glass. Kling 3.0 users separately call out warped hands ([r/KLING](https://www.reddit.com/r/KLING/comments/1rb84jf/kling_30_is_oddly_censored_among_other_issues/), Feb 2026).
- The room changes between cuts: props, wardrobe, and background are regenerated rather than continued. An LTX-2.5 production note describes a shot that was supposed to move a fox from forest to lake and instead cross-dissolved to a different fox, and says 3 of 4 takes gave a goat the wrong horns ([Hugging Face, Nov 2026](https://huggingface.co/blog/video-trainium3)).

Faces also homogenize when the model’s default person is stronger than the cast list. Distinct roles need distinct locked sheets, or the second character becomes a cousin of the first.

## 4. Voices and mouths

Dialogue audio and mouth movement are separate failures, and both are reported.

- Voices are not stable across shots. The two-character thread lists timbre changes next to face drift.
- Each shot invents its own soundtrack. The LTX-2.5 note says leveling the bed does not make the room tone continue.
- Overlapping speakers and music make lip-sync worse. Sync Labs’ own guide says one speaker per track, clean speech, and a frontal face. Profile and obstruction degrade lipsync-2. Mixed languages in one track drift. Without a selected face, the model syncs the most prominent face, or the wrong one ([Sync Labs](https://sync.so/docs/compatibility-and-tips/improving-lip-sync-quality)).
- The designated listener also mouths the line. Hedra users report both people lip-syncing in a two-shot, including after a speaker was selected ([r/AIanimation](https://www.reddit.com/r/AIanimation/comments/1p9s2gy/nonspeaker_character_also_lipsyncs_in_ai_tools_is/), Nov 2025). An API user asked for a way to name the speaker because over-the-shoulder shots assigned the line to the foreground face or to both mouths ([Hedra feature request, Nov 2025](https://hedra.featurebase.app/p/auto-targeting-of-designated-speaker-in-multi-person-image-using)).
- Mouths look wrong even when the timing is close: no tongue, stretched lips, stiff face. That is the Gen-3 comment thread above.

Prosody and turn-taking are not fixed by a better viseme. A flat read, a pause in the wrong place, or two voices with the same pace still sounds like one narrator wearing two names. That has to be directed in the audio stem before any mouth is animated.

## 5. Assembly and 9:16

Stitching model clips is not an edit.

- Color, grain, and exposure restart every shot because each clip is a new sample.
- Transition timing is whatever the model faded into, including unrequested dissolves.
- Music and dialogue fight because the video model mixed them together. There is no stem to duck.
- On-screen text and subtitles garble. The viral Gen-3 comments called out a broken logo. Burned-in text should be treated as untrustworthy.
- Vertical delivery crops a frame that was composed for 16:9 and cuts off hands, eyelines, and the second actor. Aspect ratio has to be chosen before the stills, which is already DramaBox’s project lock.
- There is no reliable control to fix one hand or one look. Users extend, regenerate, or give up. Runway Gen-3 image-to-video was called out for burning credits on slow zooms with no real motion ([r/runwayml](https://www.reddit.com/r/runwayml/comments/1io6tyt/gen3_imagetovideo/), Feb 2025). A 10-second ceiling, reported for several cinema modes, means the episode is an assembly of shots no matter what the marketing says. LTX’s review and Higgsfield’s own production notes both send the finish to Premiere or Resolve.

## 6. Credits, filters, and tenants

The expensive part is the miss, not the list price. Reported spends:

- About half a Runway credit pack on roughly 15 seconds of “AI soap” footage ([r/aivideomaking](https://www.reddit.com/r/aivideomaking/comments/1wtfc2c/runway_credits_are_crazy_what_are_you_using_for/), Sep 2026).
- 500 credits for 20 seconds on Kling 3.0 through Runway, with one regeneration ([r/generativeAI](https://www.reddit.com/r/generativeAI/comments/1rqcmj6/how_do_you_deal_with_credit_usage/), Mar 2026).
- A maker who stopped treating every 2.5 second insert as a hero shot after hours of retries ([r/generativeAI](https://www.reddit.com/r/generativeAI/comments/1u4mm5g/the_expensive_part_of_ai_video_isnt_the_credits/), Jun 2026).
- A Veo user who priced a minute at $30 before retries and described $450–$750 once failed generations were included, in a post that is also selling a cheaper route ([r/PromptEngineering](https://www.reddit.com/r/PromptEngineering/comments/1mxb375/how_i_cut_my_ai_video_costs_by_80_and_actualy_got/), Aug 2025). Use the list price, not the savings claim.
- Someone who spent about $1,000 across tools and concluded single-clip quality was no longer the scarce thing; a repeatable workflow was ([r/generativeAI](https://www.reddit.com/r/generativeAI/comments/1swqt63/i_spent_1000_on_ai_video_tools_most_of_them_arent/), Apr 2026).

The working habit in the comments is: lock stills, test motion for about 3 seconds, generate the long clip only after that, and do not use the expensive model on a throwaway insert.

Filters block scenes that dramas need and allow scenes that look similar. Runway users ask whether a gunfight is possible and are pointed at a policy that prefers stylized, non-graphic action ([r/runwayml](https://www.reddit.com/r/runwayml/comments/1swmw7b/are_gunfights_and_violence_allowed_on_runway/), Apr 2026). Kling users report a staff-beam destroying buildings being blocked, and a historical combat prompt being rejected, while other violent-looking clips exist ([r/KLING](https://www.reddit.com/r/KLING/comments/1rb84jf/kling_30_is_oddly_censored_among_other_issues/)). Hedra’s review summary calls the filter sensitive on harmless material. The failure is inconsistency, not the existence of a filter. A product that promises “no safety limits” is not the fix, and it is not a promise this project should make.

Multi-tenant products add a second class of loss. The shot’s identity, wardrobe, axis, and speaker are not in the prompt the user can see, so the next stage regenerates them. Assets leak across projects when the file store is global. A fully automatic pipeline spends the credit before a person can reject the eyeline. LTX’s storyboard is the counterexample that exists: a shot list a person can reorder before video. Most generators skip that gate.

## 7. What actually reduces each class

These are patterns already used in production notes and vendor APIs. They are not a claim that a model has solved the defect.

| Failure | Control that exists outside the video model |
| --- | --- |
| Forgotten motive, prop, wardrobe | A scene graph stored per episode: who wants what, what they wear, what they hold, what is true. The rewriter may not contradict it. DraMaze’s result says semantic search is the wrong memory; store causal facts, not similar paragraphs. |
| Trope loops and bad hooks | A human lock on the script before any image. Reject a beat that repeats the previous reversal mechanism. |
| Shot list ignores geography | Generate coverage from the graph: axis, camera side, screen direction, look height. A reverse shot that fails the direction check never becomes a video job. |
| Identity drift | A multi-angle sheet, approved once. Every shot is image-to-video from a still that used that sheet. One photo is not a lock. |
| Merged bodies and bad hands | Fail the take. Do not offer “fix the hand” inside the clip. Regenerate from the approved still, or replace the shot. |
| Eyeline and 180 | Record screen direction on the shot. Reject a pair where both look the same way unless the graph says they are looking at a third thing. Do not mirror the frame. |
| Voice drift and bad turns | Cast voices are chosen once. Each line is its own stem, with the listener silent. Pace and emotion are directed on the stem. |
| Wrong mouth, both mouths | Lip-sync is a later pass. One face box per line. Frontal or mild three-quarter stills. No music under the stem. Profile and a covered mouth fail the shot instead of shipping. |
| Flicker, grade, loudness, fake subtitles | FFmpeg normalizes grade and loudness. Dialogue comes from the stems. Room tone is one shared bed. Titles are rendered, not generated. |
| 9:16 crop | Aspect ratio is fixed on the project before the first still, already in the brief. |
| Credit burn | Still, then a short motion test, then the full duration. Draft model for the test. The confirm dialog shows cost. A continuity reject does not call the video model. A provider success that fails to store is recovered, not resubmitted. |
| Filter roulette | A written policy for fictional conflict, applied once, with the blocked reason shown. Graphic and disallowed categories stay blocked. |
| Lost state across a team | Organization-scoped rows and files. The shot row is the state. The prompt is a view of that row. |

## What DramaBox should refuse to promise

It cannot make every generated face, hand, and mouth correct. The models in the public record still miss, including the ones sold as consistency products. The quality bar is that a bad take does not reach the timeline, does not get billed twice, and does not erase the previous good still.

The audience data says a flawless render with a stalled, repetitive plot still loses the viewer. Script state and the human locks are the quality feature. The video model is the last step, and only for shots that already have a direction, a face, and a single voice.
