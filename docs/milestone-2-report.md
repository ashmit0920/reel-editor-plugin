# Milestone 2 report: core pipeline

**Exit criterion (PRD):** stages 1–9 working on the Linen look with the in-chat button flow;
8 of 12 test clips pass all checks.

<!-- SUMMARY -->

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

<!-- RESULTS -->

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

<!-- FACES -->


## 4. Word timing

The PRD asks for captions within 80 ms of the words. Milestone 1 tested our own timing; this
milestone checks the transcript's word times against speech whose times are known exactly:
`tests/e2e/timing.mjs` speaks a script word by word with a synthetic voice, records where every
word starts and ends, runs ingest → normalise → transcribe, aligns the transcript to the script
and measures the error.

| Voice | Background | Words found | Start error, median / p90 / max | End error, median / p90 / max |
|---|---|---|---|---|
| slt | clean | 100% | 53 / 153 / 271 ms | 45 / 144 / 249 ms |
| kal | noise | 94.6% | — / 140 / — ms | max 296 ms |
| awb | noise | 96.4% | — / 152 / — ms | max 351 ms |

**The median meets 80 ms; the 90th percentile (140–153 ms) does not.** Parakeet places words on
an 80 ms grid and tends to stretch a sentence's last word through the pause after it (seen up to
1.6 s). Word ends are now pulled back to where the voice actually stops, using the clip's own
loudness with a noise floor, which brought the worst end error from over a second to 0.35 s.
What remains is about one 80 ms step either way. Captions appear per word, so a 150 ms early or
late word is visible to a careful eye but not jarring. A synthetic voice is cleaner than a person;
checking against a hand-labelled real recording is still worth doing (§9).

## 5. The in-chat flow

<!-- FLOW -->

## 6. Acceptance criteria

<!-- AC -->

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
   costs words on screen in clips
   that cut to extreme close-ups: <!-- HIDDEN -->.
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
| Word timing p90 about 150 ms | Some words appear a beat early or late | Check against a hand-labelled real recording; consider a finer-grained aligner for word ends |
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

