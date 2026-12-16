# Milestone 3 report: looks and builder

**Exit criterion (PRD):** all 4 presets plus the custom look builder and tweak chips. 4 looks
each judged premium by 3 outside creators.

**Result: built and tested; the outside judging is ready for you to send.** Four looks (Linen,
Sticker, Mono, Marquee), nine quick changes on the result screen, **Save as my look**, and a look
builder that makes an original look from the person's own reels or from a reel they like.
**All 12 test clips pass all eight checks in every look (48 of 48 reels).** The in-chat flow, now with the look picked first, the new quick changes, saving a
look and building one, passes a scripted walk through the same commands the skills call
(51 checks). The judging page holds the same three clips made in each look, side by side, with a
three-button form per look: **[Reel look test](https://claude.ai/artifact/RLm1td7VvpMTpadp9EPfMC)**. The exit needs three outside creators, and
finding them is yours.

![The same moment in each look](milestone-3/looks.jpg)

*The same moment of one clip, made in each look with the same plan: Linen, Sticker, Mono,
Marquee. NASA footage, used under NASA's media guidelines; no endorsement implied.*

Contents: [1 What was built](#1-what-was-built) · [2 The four looks](#2-the-four-looks) ·
[3 Quick changes and Save as my look](#3-quick-changes-and-save-as-my-look) ·
[4 The look builder](#4-the-look-builder) · [5 Results on the 12 clips](#5-results-on-the-12-clips) ·
[6 Judging kit](#6-judging-kit) · [7 The in-chat flow](#7-the-in-chat-flow) ·
[8 Acceptance criteria](#8-acceptance-criteria) · [9 Decisions](#9-decisions) ·
[10 Known limits and risks](#10-known-limits-and-risks) · [11 Milestone 4](#11-proposed-milestone-4-plan)

---

## 1. What was built

| Part | What it does now |
|---|---|
| Four looks | Linen (calm), Sticker (playful), Mono (minimal), Marquee (loud). Each is a whole edit recipe: type, caption style, colours, pace, camera moves, title entrances and sound |
| Shared font catalogue | `fonts/`: 8 OFL families from Fontsource (Latin and Latin Extended), with the width of each face measured in the browser so captions are sized before layout. Every look, built-in or the person's own, draws from it |
| Composer features | Captions on pills or bars (always readable, never need a backing), per-word bar tiles for typed captions, a highlighter that swipes behind a word, a pop on the word that matters, four title entrances (rise, pop, slam, wipe), hard punch-ins, zooms on a beat after the opening line, the opening line keeping its full size while captions under it step aside |
| Sound | Three new music beds made by the software (pulse, drive, pluck), mixed from layered tones and finished to −20 LUFS under the voice; the sound effects of each look |
| Quick changes | Bigger or smaller captions, warmer or cooler colours, a new highlight colour, calmer or livelier pace, less or more sound. Each changes only this reel's copy of the look and keeps every colour readable |
| Save as my look | Saves the reel's look with its changes into `~/Reel Studio/Looks/`, described in plain words ("Based on Linen, with bigger captions and warmer colours.") and offered next time after the four built in |
| Look builder | `study` measures finished reels (pace, quiet, colours, a sheet of frames); Claude looks at the frames and writes a short description; `make-look` builds an original look from it with our own fonts, styles and sounds, refuses handles, links and ©/™/® marks, and keeps it readable |
| Studio flow | The look is picked first (it carries the pace, and so the cut to recommend); the result screen offers the quick changes, then **Save as my look** and **Next clip** |
| Readability check | Now samples every frame a caption is on screen (§5) |

New commands: `study`, `look-options`, `make-look`, `save-look`; `tweak` takes the four new
changes; `auto` and the 12-clip runner take `--look`.

## 2. The four looks

Names are original: none of the reference product's preset names, designs, copy or assets are
used. The PRD's "Hook" became **Marquee**, because "hook" is already the opening line in the
plan and the studio's words; Sticker and Mono kept the PRD's working names.

| Look | Mood | Type | Captions | Pace and motion | Sound |
|---|---|---|---|---|---|
| Linen | Calm and high-end | EB Garamond italic + Inter | lowercase, rising word by word; the word that matters in italic serif; soft backing only when the picture is bright | Natural cut, gentle push-ins, titles rise | chimes, warm pad |
| Sticker | Playful and warm | Fredoka + Caveat (handwritten) | cream pills tilted a little, popping in; one key word in coral | Natural cut, bouncy pops, a zoom every 7 s | pops and clicks, pluck bed |
| Mono | Minimal and confident | Space Grotesk + IBM Plex Mono labels | white words typed onto a black bar; one word in lime | Tight cut, hard punch-ins, titles wipe on, a zoom every 6 s | ticks and a soft whoosh, pulse bed |
| Marquee | Loud and scroll-stopping | Anton (condensed caps) + Inter Extra Bold | one or two huge outlined words; a yellow highlighter swipes behind the key word | Tight cut, a slammed opening line, a zoom every 2.8 s | hits and whooshes, drive bed |

Each look ships `look.json` (the recipe), `look.css` (its drawing, with every colour a CSS
variable so quick changes reach it), and nothing else: fonts come from the shared catalogue.
`looks.test.mjs` checks that every look has an original name, is distinct from the others in type,
caption style and pace, has its fonts and sounds on file, and keeps text on its surfaces at 4.5:1
or better over dark and bright pictures.

## 3. Quick changes and Save as my look

| Chip | Change |
|---|---|
| Bigger / smaller captions | Caption size up or down a step (never smaller than the look's minimum, never shrinking a look already larger than the cap) |
| Warmer / cooler colours | Every colour steps toward or away from orange; near-greys take a warm or cool tint. A highlight that would stop reading is deepened or lightened until it reads, and only reverted if that fails. The highlight always visibly changes (tested on all four looks) |
| New highlight colour | The next of 12 highlight colours that reads in this look, the way the look uses it (on a pill, on a bar, behind a swiped word, or bare over the picture) |
| Calmer / livelier pace | Camera moves softer or harder, and the look's beat zooms less or more often; the cut stays as chosen |
| Less / more sound | Effects and music down or up |

Readability rules every change keeps: text on a pill or bar 4.5:1 over dark and bright pictures,
a highlight on a surface 3:1, ink on a swiped highlight 4.5:1, a bare highlight bright enough to
read with the look's shadow. Picking another look starts the changes afresh.

**Save as my look** writes the reel's look into the Looks folder atomically (a half-written look
never appears), checks it loads like any preset, and never overwrites a built-in look.

## 4. The look builder

Three ways in, from the `look-builder` skill:

1. **From my own reels.** Three or more finished reels in `~/Reel Studio/Portfolio`. `study`
   measures each (shot changes per minute, quiet share, main colours, a mood guess) and makes a
   sheet of 8 frames per reel. Claude reads the sheets and writes a short description (type by
   feel, caption style, words on screen, colours, pace, sound) from the choices `look-options`
   lists. `make-look` builds it on the closest built-in look's drawing, swaps in the chosen faces
   and colours, and saves it.
2. **Like a reel I saw.** The same, from one saved video. The skill takes the feel only (pace,
   amount of text, light or dark, surface or none, loudness, warm or cool) and never the
   creator's name, handle, logo, watermark, artwork, exact colours, layout, font or words; the
   look is named after its feel. The builder refuses names and end lines that carry handles,
   links or ©/™/® marks.
3. **Change a preset.** Make a reel, use the quick changes, then **Save as my look**.

Every built look is kept readable whatever colours were asked for: a mid-grey pill, for
example, is darkened or lightened until its text reads at 4.5:1 (`own-looks.test.mjs` tries
dozens of awkward colour sets). Tried on three of the test reels as a Portfolio: the study read
their pace as medium and their colours correctly, and two looks built from it ("Field Notes",
"Sunday Paper") laid out and passed the layout check.

## 5. Results on the 12 clips

Final code, every clip unattended from the Inbox to Exports, once per look
(`node tests/e2e/run.mjs --look <id>`; a rules-based plan, no Claude judgement). The eight checks
are those of Milestone 2: made, text clear of faces and app buttons, 1080x1920, right length,
loudness, subtitles, caption word limit, original untouched. Machine: 4-core cloud Linux, no GPU.

| | Linen | Sticker | Mono | Marquee |
|---|---|---|---|---|
| Clips passing all 8 checks | **12 of 12** | **12 of 12** | **12 of 12** | **12 of 12** |
| Cut used | Natural | Natural | Tight | Tight |
| Time to make, all 12 | 96:24 (4.0×) | 85:12 (3.5×) | 82:03 (3.4×) | 105:37 (4.3×) |
| Loudness (LUFS) | -14.7 to -14.1 | -14.6 to -14.2 | -14.6 to -14.1 | -14.7 to -13.8 |
| Highest true peak (dBTP) | -1.34 | -1.41 | -1.34 | -1.21 |
| Captions | 1207 | 1252 | 1251 | 2223 |
| Stepped aside in close-ups | 78 (6%) | 98 (8%) | 101 (8%) | 166 (7%) |
| On a pill, bar or backing | 57% | 100% | 100% | 65% |
| Most check rounds | 3 | 2 | 2 | 3 |

| Clip | Clip → reel (Linen / Mono) | Linen | Sticker | Mono | Marquee |
|---|---|---|---|---|---|
| `dim-room.mp4` | 1:40 → 1:31 / 1:29 | **pass** 6:19 | **pass** 6:01 | **pass** 5:45 | **pass** 6:28 |
| `fast-talker.mp4` | 1:11 → 1:07 / 1:06 | **pass** 5:21 | **pass** 4:24 | **pass** 4:26 | **pass** 5:58 |
| `framed-low.mp4` | 1:24 → 1:10 / 1:07 | **pass** 3:58 | **pass** 3:45 | **pass** 3:40 | **pass** 4:54 |
| `nasa-asknasa-astronaut.mp4` | 3:53 → 3:33 / 3:29 | **pass** 15:01 | **pass** 13:04 | **pass** 12:44 | **pass** 15:43 |
| `nasa-asknasa-sun.mp4` | 5:35 → 5:27 / 5:23 | **pass** 22:39 | **pass** 20:21 | **pass** 19:04 | **pass** 25:07 |
| `nasa-christmas-crew.mp4` | 2:33 → 2:16 / 2:14 | **pass** 10:23 | **pass** 9:11 | **pass** 8:45 | **pass** 11:05 |
| `nasa-iss-floating-qa.mp4` | 3:00 → 2:27 / 2:22 | **pass** 11:36 | **pass** 10:07 | **pass** 9:50 | **pass** 14:39 |
| `nasa-megan-back-to-school.mp4` | 1:24 → 1:10 / 1:07 | **pass** 5:59 | **pass** 5:02 | **pass** 4:46 | **pass** 6:03 |
| `phone-portrait-rotated.mov` | 0:47 → 0:43 / 0:41 | **pass** 2:59 | **pass** 2:51 | **pass** 2:47 | **pass** 3:08 |
| `phone-vfr.mp4` | 1:15 → 1:12 / 1:11 | **pass** 5:28 | **pass** 4:46 | **pass** 4:56 | **pass** 5:35 |
| `short-clip.mp4` | 0:18 → 0:18 / 0:17 | **pass** 1:44 | **pass** 1:24 | **pass** 1:18 | **pass** 1:47 |
| `wikipedians-speak-gautam-john.webm` | 1:24 → 1:11 / 1:08 | **pass** 4:56 | **pass** 4:16 | **pass** 4:02 | **pass** 5:10 |

- **All 48 reels pass.** Loudness lands at −14 ± 0.7 LUFS in every one, true peak −1.2 dBTP or
  lower.
- **Captions step aside** only in clips that cut to extreme close-ups (Sun, astronaut, dim-room),
  as in Milestone 2. Marquee's one- and two-word captions are more numerous, so more of them fall
  in those close-ups.
- **Linen is backed more often than in Milestone 2** (57% of captions, was about 36%): the
  stricter readability check (below) now backs every caption on the astronaut and ISS clips, whose
  bright sets have white patches behind the text for a frame or two. Linen's time rose from 3.4×
  to 4.0× the clip's length: the layout check took 17 minutes across the 12 clips against 9 for
  Sticker, because bare text gets a second round once backings are added, and sampling every
  frame costs more.
- **Marquee takes longest** (4.3×): a zoom every 2.8 s gives the engine more distinct frames to
  draw. See §10 on its dark box.
- Times are per look on one machine; in the studio a person makes one look per reel.

### What the runs and the judging videos found

| Found on | What happened | Change |
|---|---|---|
| Mono, short clip | The checker held the video back: the opening line and end card "not visible when measured" | The wipe entrance left a clip-path on the card; it is cleared once the wipe ends |
| Marquee, first stills | The opening line shrank to 72% when captions sat under it | A title first tries full size with the captions under it stepping aside, before shrinking |
| Mono, first stills | Captions shrank to fit long groups | Fewer, shorter words per caption (2–4, 22 characters) |
| Sticker, a test | Coral on cream read at 2.7:1 | Deepened to #E8502F (3.5:1) |
| Builder, a test | A mid-grey pill could not carry readable text in any colour | The builder moves the pill toward light or dark until it does |
| Linen, flow walk | "Warmer colours" changed Linen's cream highlight by a shade nobody would notice | Stronger tints, and warmer also means richer when a colour is already near orange |
| Megan, judging video | White Linen captions over a shuttle launch's white smoke, at 0:35, unreadable for a moment: the picture turned bright in the last 0.3 s of a caption, and the checker sampled only three moments per caption | The checker now samples every analysis frame while text is on screen, against the brightest 10% behind it (was 20%). A new test catches a bright shot that cuts in mid-caption. All 12 judging videos and every run here use the fixed check |

## 6. Judging kit

**[Reel look test](https://claude.ai/artifact/RLm1td7VvpMTpadp9EPfMC)** (private to you until you share it).

- The same three clips in each of the four looks: an astronaut to camera (Megan McArthur), an
  interview on a white wall (Gautam John, Indian English), and a crew of two to six on a busy
  set (Christmas message). Plans were written the way Claude writes them in the studio (opening
  line, highlighted words, a section title, the end line), and each clip uses its look's
  recommended cut. No hand edits. One plan change: Marquee allows six words in the opening line,
  so the interview's line became "Wikipedia shouldn't work. But it does." (the plan check refused
  the seven-word one, as it would in the studio).
- One question per look, **Premium / Almost / Not yet**, a line on what would make it better, and
  **Copy my answers** to paste into a message back to you. Answers stay in the judge's browser
  until they copy them; nothing is collected.
- Made by `node tests/e2e/judging.mjs <folder>`; the 12 videos are about 90 MB as web copies, so
  they live on the page, not in the repository.
- Footage credits are on the page. The Gautam John clip is CC BY-SA 3.0, so the edited versions
  are shared under the same licence; NASA clips under NASA's media guidelines, no endorsement.

The PRD's exit is "judged premium by 3 outside creators". A suggested bar: each look gets
**Premium** from at least 2 of 3 and no **Not yet**. I'll act on the "what would make it
better" lines.

## 7. The in-chat flow

`tests/e2e/flow.mjs` walks the studio's commands in the skill's order on the 18 s clip and checks
each step's result: **51 checks, all pass, 52 commands, 8 minutes.** New in this milestone:

- all four looks offered in order and previewed on the person's own frame; the look picked before
  the cut, and its recommended cut used;
- Warmer colours: the highlight changes and reaches the layout;
- Save as my look: saved under the name given, described in plain words, keeps the changes, and
  offered next time after the four;
- Look builder: the clip studied from Portfolio, the choices offered, a handle refused, a look
  built, then previewed with all six looks, chosen, laid out, checked and made; its lime highlight
  is in the layout; quick changes start afresh;
- the original byte-identical at the end, as before.

## 8. Acceptance criteria

Tests: `npm test` (**109 unit tests**, about 6 s) and `bash tests/run.sh` (adds word timing, the
12 clips and the flow walk).

| PRD criterion | Status | Evidence |
|---|---|---|
| **Milestone exit: 4 looks each judged premium by 3 outside creators** | ⏳ **yours to run** | Judging kit (§6) |
| All 4 presets | ✅ | `looks.test.mjs`; §5 |
| Custom look builder: from own reels | ✅ | `own-looks.test.mjs` (study, build, save); flow walk |
| Custom look builder: from a reference reel | ✅ from a saved file; ⚠️ not from a link | The skill asks the person to save the video (§9) |
| Tweak chips (Bigger captions, Warmer colours, Calmer pace, Less sound) + Save as my look | ✅ | `plan-look.test.mjs`, `own-looks.test.mjs`; flow walk |
| Result screen: chips, Save look, Next clip | ✅ in the skill and the flow walk; ⏳ live | `copy.test.mjs`; `flow.mjs` |
| IP: no copied preset names, designs, copy or assets; the builder copies no logos, watermarks or exact templates | ✅ | Original names and designs (`looks.test.mjs`); builder refuses branding (`own-looks.test.mjs`); the skill's rules (`copy.test.mjs`) |
| Every decision point offers buttons; no jargon | ✅ | `copy.test.mjs`, now also over the look builder |
| Original byte-identical | ✅ | Every run and the flow walk |
| Every reel passes safe-zone and face checks | ✅ | 48 of 48 reels (§5) |
| Licences on file for fonts, sounds, music | ✅ | `LICENSES.md` lists all 8 font families and every sound; `licenses.test.mjs` checks every font in the catalogue |

## 9. Decisions

New decisions for review:

1. **"Hook" is called Marquee.** "Hook" is the opening line everywhere else in the studio; two
   meanings would confuse. Sticker and Mono kept the PRD's names. All four are easy to rename.
2. **The look is picked before the cut.** A look carries a pace: Mono and Marquee recommend
   Tight, Linen and Sticker Natural. The person still chooses.
3. **Reference reels from a saved file, not a link.** The builder doesn't download videos from
   links (platform terms, and someone else's video). The skill asks the person to save it and
   drop it in. If you want link support, it needs a decision on which sites and on terms.
4. **Built looks start from one of our four drawings.** A look the builder makes uses the
   caption drawing of the nearest built-in look (plain, pill, bar or outline) with its own fonts,
   colours, pace and sound. It cannot invent a new drawing style, which also keeps it from
   copying one.
5. **Music is made by the software.** Three new beds, mixed from simple tones. **I can't hear
   them**: they are checked by loudness, waveform and spectrum only. Please listen to a few of the
   judging videos with sound on, and tell me if any bed sounds cheap; licensed music (with a
   clear licence on file) is the alternative.
6. **A stricter readability check** (§5): more captions get Linen's soft backing on bright or busy
   footage. The surface looks (Sticker, Mono) are unaffected.
7. **Still open from earlier milestones:** the GSAP licence for a paid product, the plugin icon,
   and the plugin licence (`UNLICENSED`).

## 10. Known limits and risks

| Limit or risk | Impact | Proposal |
|---|---|---|
| Music unheard by me (§9) | A bed could sound thin or cheap | Your ears, and the creators'; licensed music if needed |
| Marquee's dark box behind words | The readability check does not count Marquee's thick outline, so on bright or busy sets every caption gets a dark box (6 of 12 clips) | The outline may be enough on its own (as with meme-style text). Ask the judges; if they find the box heavy, I'll count the outline as backing and re-run Marquee |
| Marquee takes longer to make | 4.3× the clip's length against 3.4–3.5× for the others: a zoom every 2.8 s means more distinct frames to draw | Acceptable; noted for the M1 timing |
| Built looks are limited to four caption drawings | A reference with a very different style comes out as the nearest of the four | More drawings later (e.g. a karaoke fill, a boxed word) as new presets, each original |
| The study's mood and pace are rough | It measures shot changes, quiet and colour, not editing style | Claude's eye on the frame sheets does the real judging; the numbers are hints |
| Text burned into footage | Unchanged from Milestone 2: name straps and source captions are not seen | M4: a small text finder that treats burned-in text like a face |
| Fonts cover Latin only | A clip in Hindi, Arabic or Japanese would fall back to system fonts | Add Noto families to the catalogue when non-Latin clips come up |
| No live run in Claude Code or Cowork | The button flow is tested through the commands the skills call | Your item 4 from Milestone 1 |
| Judging by 3 outside creators | Not done | Yours: the kit is ready |

## 11. Proposed Milestone 4 plan

Milestone 4 in the PRD: **installer and polish. One-file install, doctor check, sample clip,
plain-language errors, Windows guide. Exit: 9 of 10 testers install without help.**

1. A one-file install that sets up FFmpeg checks, the engine, the speech model and the folders,
   with progress in plain words.
2. A bundled sample clip (our own recording, with a release) so a first reel works before the
   person has a clip.
3. The readiness check as the first step of every session, with fixes in plain words.
4. A Windows guide and a Windows run of the 12 clips.
5. Fixes from your judging round and from a live run in Claude Code and Cowork.
6. Carried over: an M1 timing, real phone clips, burned-in text, the icon and licences.
