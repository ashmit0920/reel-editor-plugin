# Milestone 2 report: core pipeline

**Exit criterion (PRD):** stages 1–9 working on the Linen look with the in-chat button flow;
8 of 12 test clips pass all checks.

**Result: 12 of 12 test clips pass all eight checks** (made, text clear of faces and app
buttons, 1080x1920, right length, loudness, subtitles, caption word limit, original untouched),
against an exit target of 8. The first full run passed 6 of 11; every failure there was the
checker holding a video back, and fixing them led to a better face finder, captions and titles
that step aside in close-ups, and steadier loudness. The in-chat flow, with every change offered
after the video exists, passes a scripted walk through the same commands the skill calls
(37 checks). Making a reel takes about 3.4× the clip's length on a 4-core machine with no GPU:
**an 84-second clip in 3½ to 5¼ minutes.**

![Four frames from finished reels](milestone-2/frames.jpg)

*From the final run: the opening line on a speaker who drifts across a busy set (ISS); the
opening line shortened to end before a close-up cuts in (dim room; the name strap is burned into
the source); captions low and clear of both crew members (Christmas message); a backed caption
on a bright set (Sun). NASA footage, used under NASA's media guidelines; no endorsement implied.*

Contents: [1 What was built](#1-what-was-built) · [2 Results on the 12 clips](#2-results-on-the-12-clips) ·
[3 What the runs found](#3-what-the-runs-found-and-what-changed) · [4 Word timing](#4-word-timing) ·
[5 The in-chat flow](#5-the-in-chat-flow) · [6 Acceptance criteria](#6-acceptance-criteria) ·
[7 Decisions](#7-decisions) · [8 Known limits and risks](#8-known-limits-and-risks) ·
[9 Milestone 3](#9-proposed-milestone-3-plan)

---

## 1. What was built

All nine stages run from `scripts/rs.mjs`, each a plain command that answers in JSON, and the
`reel-studio` skill walks the person through them with buttons (AskUserQuestion) at every
decision. Claude's judgement (which retakes and tangents to cut, the opening line, highlighted
words, section titles, the post text) goes into the plan; everything measurable is done by
scripts.

| Stage | What it does now |
|---|---|
| 1 Ingest | Copies the clip from the Inbox into a project; the original is hashed before and after every step and never opened for writing |
| 2 Normalise | 1080x1920 at a constant frame rate, rotation flags applied, framed on the face, speech levelled to −14 LUFS; faces measured every 0.5 s (new face finder, §3) |
| 3 Transcribe | Parakeet v3 on the device (whisper as fallback), word ends pulled back to where the voice stops (§4) |
| 4 Cuts | Silences, fillers and retakes found by script; Claude adds or restores cuts by judgement; Tight / Natural / Keep everything, each with its length |
| 5 Look | Linen, with its fonts bundled; with more than one look, a preview of each on the person's own frame |
| 6 Plan | Claude writes it from a draft; the plan check catches missing words and over-long lines |
| 7 Preview | A sheet of frames for approval before anything is made |
| 8 Layout check | Measures every caption and title in real frames: clear of the face, inside the app-safe area, readable against the picture; moves or backs what fails, up to 3 rounds |
| 9 Make and deliver | Final video, subtitles, cover and post text into Exports; loudness finished to −14 LUFS and −1 dBTP or lower; engine frame cache emptied |

New in this milestone, beyond the stages themselves:

- **Readable captions.** The picture behind every caption and title is sampled through the
  camera's zoom and compared with the text colour (WCAG ratio, brightest 20%). Below 2.5:1 the
  text gets Linen's soft backing; when 30% of captions need one, all get it so the style holds
  steady; a caption between two backed ones is backed too.
- **Placement that copes with real footage.** Text keeps clear of every face in shot, not just
  the speaker's. Extra clearance asked for by the checker is a preference, not a rule. When no
  centred spot is clear, text slides sideways. In close-ups with no clear spot, the captions step
  aside (every word stays in the subtitles file, and Claude says so in one sentence); captions
  also step aside for the opening line if it has nowhere else to go.
- **No internet needed to make a reel.** Inter and EB Garamond are bundled (OFL); GSAP comes
  from the copy inside the installed engine.
- **Engine hygiene.** Telemetry, update checks and the engine's own skill install are off on
  every call; its frame cache lives in our cache folder and is emptied after delivery.
- **12 test clips** with sources and licences (`tests/clips/README.md`), a fetch script and a
  script that derives the edge cases no open footage provides (rotated HEVC, variable frame rate,
  dim room, framed low, fast talker).
- **Tests:** 78 unit tests (`npm test`, about 4 s), the 12-clip run (`tests/e2e/run.mjs`), a word
  timing check against known times (`tests/e2e/timing.mjs`) and a walk of the in-chat flow with
  every change offered after the video exists (`tests/e2e/flow.mjs`).

## 2. Results on the 12 clips

Final code, every clip unattended from the Inbox to Exports (`node tests/e2e/run.mjs`). Machine:
4-core cloud Linux, no GPU. "First run" is the code before this milestone's fixes (§3).

| # | Clip (PRD case) | First run | Final | Clip → reel | Time to make (× clip) | Faces found in samples (+ others in shot) | Captions stepped aside | Backed | Check rounds | LUFS / dBTP |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `phone-portrait-rotated.mov` (rotated phone clip, HEVC, Portuguese) | — | **pass** | 0:47 → 0:43 | 2:35 (3.3×) | 84/93 | 0/29 | 29 | 2 | -14.41 / -2.31 |
| 2 | `phone-vfr.mp4` (variable frame rate) | pass | **pass** | 1:15 → 1:12 | 4:27 (3.6×) | 105/150 | 5/64 | 11 | 2 | -14.29 / -1.34 |
| 3 | `dim-room.mp4` (dim room) | fail | **pass** | 1:40 → 1:31 | 5:30 (3.3×) | 113/200 (+2) | 18/96 | 0 | 1 | -14.14 / -2.23 |
| 4 | `nasa-asknasa-astronaut.mp4` (bright white set, close-ups, 3:53) | fail | **pass** | 3:53 → 3:33 | 13:23 (3.4×) | 392/467 (+1) | 19/177 | 57 | 2 | -14.35 / -1.45 |
| 5 | `framed-low.mp4` (framed low) | pass | **pass** | 1:24 → 1:10 | 3:24 (2.4×) | 130/168 (+32) | 0/68 | 0 | 1 | -14.27 / -2.34 |
| 6 | `nasa-iss-floating-qa.mp4` (speaker moves; long silences; 3:00) | fail | **pass** | 3:00 → 2:27 | 10:13 (3.4×) | 360/360 | 0/145 | 31 | 2 | -14.20 / -2.17 |
| 7 | `fast-talker.mp4` (fast talker) | pass | **pass** | 1:11 → 1:07 | 4:15 (3.6×) | 142/142 | 0/79 | 0 | 1 | -14.34 / -2.24 |
| 8 | `wikipedians-speak-gautam-john.webm` (Indian English, fillers) | pass | **pass** | 1:24 → 1:11 | 4:20 (3.1×) | 156/169 | 0/68 | 0 | 2 | -14.23 / -2.41 |
| 9 | `nasa-asknasa-sun.mp4` (5:35, animation with no face) | fail | **pass** | 5:35 → 5:27 | 20:08 (3.6×) | 491/670 | 36/275 | 275 | 2 | -14.35 / -1.70 |
| 10 | `nasa-christmas-crew.mp4` (several people) | fail | **pass** | 2:33 → 2:16 | 9:07 (3.6×) | 268/305 (+235) | 0/118 | 20 | 2 | -14.69 / -1.90 |
| 11 | `short-clip.mp4` (18 s) | pass | **pass** | 0:18 → 0:18 | 1:30 (5.0×) | 31/36 (+8) | 0/19 | 2 | 2 | -14.16 / -2.38 |
| 12 | `nasa-megan-back-to-school.mp4` (fan noise) | pass | **pass** | 1:24 → 1:10 | 5:11 (3.7×) | 130/168 (+7) | 0/69 | 7 | 3 | -14.28 / -2.31 |

- **Loudness:** every reel lands at −14 ± 0.7 LUFS with true peak at −1.34 dBTP or lower.
- **Time:** 24 min 24 s of footage took 84 min. Making the video is 52% of the time, normalising
  (including face finding) 18%, the layout check 16%, the cut 10%, transcription 3%. Short clips
  cost more per second (the 18 s clip took 5×) because each step has a fixed start-up.
- **Captions stepped aside** only in clips that cut to extreme close-ups. The Sun and dim-room
  clips lose 13% and 19% of captions on screen (every word stays in the subtitles file).
- **Others in shot:** the Christmas message (two to six crew) and framed-low (two astronauts) now
  keep text clear of everyone, not only the speaker.
- Megan took three check rounds; the rest one or two.

## 3. What the runs found and what changed

The first full run, on the code as it stood after the contrast and font work, passed **6 of 11**
(the rotated phone clip came later). Every failure was the checker doing its job: it held the
video back rather than deliver text over a face or audio that peaked too loud. Each led to a
change, and the changes then exposed two more problems, both fixed:

| Found on | What happened | Change |
|---|---|---|
| dim-room | The opening line covered the face at 1.8 s: the clip cuts to a close shot where only a strip at the bottom is free, and the captions held it | The opening line can take that strip and the captions under it step aside while it is up (still in the subtitles) |
| astronaut | Captions over the face in extreme close-ups (face about 1000 px wide), and the checker's request for extra room grew until nothing fitted | Captions step aside during close-ups that leave no clear spot; extra room asked for by the checker became a preference, stepped down to none |
| ISS floating | The opening line touched the face. Looking closer: the engine's face finder keeps the tallest box per frame, and on the station's busy walls that was a steady false patch at the lower left (taller than the real face in every frame from 4.0 to 6.9 s). The real face was dropped, a caption sat on his forehead, and the check passed | **New face finder** (below) |
| Sun, Christmas crew | True peak −0.77 and −0.67 dBTP after the audio encoder (limit −1) | Loudness finishing aims 1 dB under the ceiling, with a trim pass if the encoder still overshoots |
| Sun (second run) | 55 captions failed: where no face was found (animation), the checker assumed a different stand-in face from the composer's | Both use the composer's typical face, recorded in the reel's layout file |
| Sun (second run) | The new finder found extreme close-ups the old one missed (face half out of frame, about 430 × 900 px), so captions had been sitting over her face in the first run with the check passing | A face close to half the frame's height counts as a close-up, not only one filling the width |
| ISS (by eye) | A caption measured at exactly 2.0:1 against a white hatch passed the check but was hard to read | Minimum contrast raised to 2.5:1; a caption between two backed ones is backed too |
| dim-room (final run) | With the new finder's tighter boxes the close-up at 1.8 s leaves no room at all for the opening line | A title with no clear spot for its whole time ends sooner, down to 1 s on screen, with shorter fades; if even that won't fit it is left off screen, and Claude says so |
| Sun, astronaut | Linen lowercases captions, which turned "NASA" into "nasa" | Acronyms keep their capitals in lowercase looks |

**The new face finder.** Faces are now found with YuNet, a small face-detection network (232 KB,
MIT licence, bundled in `models/yunet`), run on the copy of OpenCV the engine already downloads.
It runs at two sizes so extreme close-ups are found too, every face in shot is kept (not just the
tallest), and boxes seen in one frame only are dropped. The engine's finder stays as a fallback.
On the same frames of the ISS clip, the old finder reported the real face plus a taller false box
every time; YuNet reported exactly the face, at 0.91–0.92 confidence. It costs about 140 ms a
frame on one core, split over four: 18 s for a 3-minute clip.

How the two finders compare on the same clips (samples with a face found; the old finder's
boxes were also sometimes on the wrong thing, as on the ISS clip):

| Clip | Old finder | YuNet |
|---|---|---|
| dim-room | 94/201 | 113/200 |
| Sun | 322/671 | 491/670 |
| astronaut | 350/467 | 392/467 |
| phone-vfr | 94/151 | 105/150 |
| ISS floating | 350/361, wrong box at 4–7 s | 360/360 |
| Gautam | 156/169 | 156/169 |

## 4. Word timing

The PRD asks for captions within 80 ms of the words. Milestone 1 tested our own timing; this
milestone checks the transcript's word times against speech whose times are known exactly:
`tests/e2e/timing.mjs` speaks a script word by word with a synthetic voice, records where every
word starts and ends, runs ingest → normalise → transcribe, aligns the transcript to the script
and measures the error.

| Voice | Background | Words found | Start error, median / p90 / max | End error, median / p90 / max |
|---|---|---|---|---|
| slt | clean | 56 of 56 | 53 / 153 / 271 ms | 45 / 144 / 249 ms |
| kal | room noise | 54 of 56 | 48 / 140 / 192 ms | 82 / 174 / 349 ms |
| awb | room noise | 55 of 56 | 63 / 152 / 320 ms | 60 / 187 / 351 ms |

Each run is a 32–34 s script of 56 words, so these are small samples. **Word starts: the median
(48–63 ms) meets 80 ms; the 90th percentile (140–153 ms) does not.** Word ends are a little
looser. Parakeet places words on an 80 ms grid and tends to stretch a sentence's last word
through the pause after it (seen up to 1.6 s). Word ends are now pulled back to where the voice actually stops, using the clip's own
loudness with a noise floor, which brought the worst end error from over a second to 0.35 s.
What remains is about one 80 ms step either way. Captions appear per word, so a 150 ms early or
late word is visible to a careful eye but not jarring. A synthetic voice is cleaner than a person;
checking against a hand-labelled real recording is still worth doing (§9).

## 5. The in-chat flow

There is no way to click buttons in the Claude app from this environment, so the flow is
tested one level down: `tests/e2e/flow.mjs` runs the exact commands `skills/reel-studio/SKILL.md`
tells Claude to run, in order, with Claude's judgement written the way the skill describes, on
the 18 s clip, and checks what each step hands back.

- Find the clip in the Inbox → ingest → normalise → transcribe → cut review (Tight 16.9 s,
  Natural 17.8 s, Keep 18.1 s) → look → plan (written as Claude would, passes the plan check) →
  preview sheet → layout check → video, subtitles and cover delivered.
- Then each change the skill offers after the video exists: **Shorter** (Natural → Tight, plan
  fixed for the words that went), **Bigger captions** (60 → 69 px), **Different opening line**
  (new line on screen), **Swap look** (a second look saved in Reel Studio › Looks, both previewed
  on the person's own frame, colours in the layout), **Less sound** (sound volume 0.35 → 0.18).
  Each one re-runs only the steps it needs and remakes the video.
- The Inbox original is byte-identical after all six videos.

**37 of 37 checks pass, 42 commands, 7 min 8 s.** The walk found one real problem: it made
draft-quality videos to save time, and delivery (rightly) refuses a draft, so the walk now
matches the real flow. The skill's copy (buttons at every stop, no jargon) is covered by unit
tests, as in Milestone 1. What is not tested is how it feels in the app with a person: that is
your Cowork and Claude Code trial.

`claude plugin validate` passes, with one warning: no icon (left for you, §7).

## 6. Acceptance criteria

Tests: `npm test` (78 unit tests, about 4 s) and `bash tests/run.sh` (adds word timing, the
12 clips and the flow walk).

| PRD criterion | Status | Evidence |
|---|---|---|
| **Milestone exit: 8 of 12 test clips pass all checks** | ✅ **12 of 12** | §2 |
| Original byte-identical | ✅ | 12 of 12 clips and all 6 videos of the flow walk; `ingest.test.mjs` |
| Every reel passes safe-zone and face checks | ✅ | 12 of 12, with the new face finder; composer and checker share one face model and one stand-in face (`layout-qa.test.mjs`, `faces.test.mjs`). Text burned into the footage is not seen (§8) |
| Captions within 80 ms at word level | ✅ our timing; ⚠️ transcript | Captions follow the transcript exactly (`captions.test.mjs`). Transcript against known times: word starts have a median of 48–63 ms (meets it) and a 90th percentile of 140–153 ms (does not); ends are looser (§4) |
| No caption over the look's max words or 2 lines | ✅ | 12 of 12 (`caption_words` check) plus the measured line count |
| Every decision point offers buttons | ✅ in the skill and the flow walk; ⏳ live | `copy.test.mjs`; `flow.mjs` (§5); a live trial is yours |
| Failed render: one plain sentence + Try again | ✅ | `errors.test.mjs`, unchanged; the checker's "held back" message is one sentence |
| Clean Mac install with only Allow clicks | ⏳ Milestone 4 | |
| Licences on file for fonts, sounds, music | ✅ | Fonts bundled with OFL texts, the face model with its MIT licence; `licenses.test.mjs` |

## 7. Decisions

Your decisions from Milestone 1, as applied:

1. **Speech to text: Parakeet** by default, whisper small.en as fallback.
2. **HyperFrames' own skills are not installed**: `HYPERFRAMES_SKIP_SKILLS=1` on every call, so
   they never compete with ours.
3. **Plugin licence left as `UNLICENSED`** for now.
4. **Cowork vs Claude Code:** left for you to try; nothing in the plugin is specific to either.

New decisions for review:

5. **A bundled face model.** YuNet (MIT) ships in the repository, 232 KB, listed in
   `LICENSES.md` with its licence text. It is the first third-party model we ship rather than have
   the engine download. The alternative was asking the engine to change its face finder.
6. **Captions step aside in close-ups.** When the face fills the frame and no clear spot exists,
   the captions for that stretch are left off screen (every word stays in the subtitles file) and
   Claude tells the person in one sentence. The other option, shrinking captions into the sliver
   of room left (under 50 px in some shots), would leave them unreadable; it was not tried. It
   costs words on screen in clips that cut to extreme close-ups: 13% of captions in the Sun clip,
   19% in dim-room, none in eight of the twelve.
7. **Titles end sooner or step aside** for the same reason, shortened to no less than 1 s.
8. **Backing rules:** below 2.5:1 a caption gets Linen's backing; at 30% of captions, all of
   them; a caption between two backed ones too. In bright sets every caption ends up backed, which
   reads as a style rather than a patch.
9. **Text may sit off-centre** when no centred spot is clear (two people in shot, or a face off
   to one side). Centred always wins when it is clear.
10. **Still open from Milestone 1:** the GSAP licence for a paid product (we now use the copy
    inside the engine rather than a CDN, but the terms are the same), and the plugin icon (the
    validator warns it is missing; the first one published becomes the permanent listing icon, so
    it should be your choice).

## 8. Known limits and risks

| Limit or risk | Impact | Proposal |
|---|---|---|
| Text burned into the footage by its makers (captions, name straps, banners) is not seen | Our captions can sit near or over it; on the rotated phone clip the source's own captions show just below ours | Raw phone footage rarely has any. M3 or M4: find burned-in text with a small text-detection model and treat it like a face zone |
| No live run in Claude Code or Cowork | The button flow is tested through the commands the skill calls (§5), not in the app with a person | Install the plugin and try it in both (your item 4); I'll fix what you find |
| Phone clips are derived, not recorded on phones | Rotation and frame-rate handling are tested; real phone colour, noise and audio are not | Two short clips from real phones, with a release, would replace #1 and #2 |
| No M1 timing | The PRD promise ("a 60 s clip in about 5 minutes") is measured only on a 4-core cloud machine with no GPU | Time the 12-clip run on an M1 or M2 Mac |
| Word starts p90 about 150 ms | Some words appear a beat early or late | Check against a hand-labelled real recording; consider a finer-grained aligner for word ends |
| Captions leave close-ups | Fewer words on screen in clips that cut to extreme close-ups | Acceptable for v1; a look with captions designed for close-ups (smaller, at the very bottom) could come with the new looks |
| Linen writes "I" as "i" | Part of its all-lowercase style; reads as a typo to some | Decide with the outside creators in M3 |
| One look | Everything is tested on Linen only | M3 |

## 9. Proposed Milestone 3 plan

Milestone 3 in the PRD: **all 4 looks, the custom look builder and tweak chips. Exit: 4 looks
each judged premium by 3 outside creators.**

1. Three more looks, original in name, type, colour and motion, each with bundled fonts and
   licences, each passing the 12-clip run and the flow walk.
2. The look builder: from a reference reel the person likes, capture its feel (type scale,
   colour, caption style, pacing) into a new look in Reel Studio › Looks, without copying logos,
   watermarks or exact templates (PRD IP rules), checked by the same tests as the presets.
3. Tweak chips for the common asks (bigger/smaller captions, calmer/livelier, less/more sound,
   different highlight colour), each a small change to the project's copy of the look.
4. Look previews on the person's own frame for all four (built in this milestone).
5. A judging kit for the outside creators: the same three clips through each look, side by side,
   with a short form. **You'll need to find the three creators.**
6. Carried over: real phone clips, an M1 timing, a hand-labelled timing check, burned-in text.

