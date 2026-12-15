# Milestone 1 spike report

**Question the spike answers:** can a Claude Code plugin drive HyperFrames to turn a raw
talking-head clip into a finished, captioned 1080x1920 reel on the person's own computer, fast
enough and reliably enough to build the product on?

**Answer: yes.** One 84 s interview clip went through every stage, by hand and then unattended,
and came out as a 65 s captioned reel with an opening card, a section title, highlighted words,
punch-in zooms, music, sounds and an end card. The layout check passed with nothing over the face
or under the app buttons, and the Inbox original was byte-identical afterwards.
**Unattended end to end: 4 min 29 s** on a 4-core cloud machine with no GPU.

![Five frames from the finished reel](spike/frames.jpg)

*Frames from the finished reel: opening line, a highlighted word, two highlights during a
punch-in, a section title, the end card. Source: "WikipediansSpeak-Gautam John" by Subhashish
Panigrahi, CC BY-SA 3.0; these frames are under the same licence. The black "s" at far left and
the logo dissolve at the very end are burned into the source footage.*

Contents: [1 HyperFrames](#1-what-hyperframes-gives-us) · [2 Layout](#2-repo-layout-as-built) ·
[3 Test reel and timings](#3-the-test-reel-and-timings) · [4 Acceptance criteria](#4-acceptance-criteria) ·
[5 Decisions for review](#5-decisions-for-review) · [6 Risks found](#6-risks-and-gaps-found) ·
[7 Milestone 2](#7-proposed-milestone-2-plan)

---

## 1. What HyperFrames gives us

Studied from the source at commit `3a8ff7f`, npm `hyperframes@0.10.46` (pinned in `config/engine.json`).

### Composition contract
- A reel is a folder with `index.html`. The root element carries `data-composition-id`,
  `data-start`, `data-duration`, `data-width`, `data-height`.
- Anything timed is an element with `class="clip"` plus `data-start`, `data-duration` and
  `data-track-index`. Never animate `display` or `visibility` on a `.clip`; animate its children.
- Sub-compositions live in `compositions/*.html`, wrapped in `<template>`, and are mounted from
  the root with `data-composition-src`. Their scene root is styled as `#root`; the host id, the
  composition id and the timeline key must match.
- Motion: one **paused** GSAP timeline per composition, registered as
  `window.__timelines["<id>"] = tl`. The engine seeks it frame by frame, so nothing may depend
  on wall-clock time, timers or unseeded randomness. Use `fromTo` inside scenes.
- Media: `<video>` keeps its sound with `data-has-audio="true"`; every `<audio>` needs an id;
  asset paths are relative (`assets/...`). Footage should have a keyframe at least every second
  (we encode the working copy with one every 0.5 s).
- Fonts: a CSS `font-family` from the engine's list (Inter, EB Garamond, Oswald, Playfair
  Display, JetBrains Mono, League Gothic, Nunito, Montserrat…) is resolved by the engine.
  **Finding:** the engine downloads these from Google Fonts on first use and caches them in
  `~/.cache/hyperframes/fonts`. It does not ship them.

### CLI commands we use
| Command | Use in Reel Studio |
|---|---|
| `doctor --json` | readiness check (Chrome, FFmpeg, memory, disk) |
| `transcribe <file> --engine parakeet\|whisper --json` | word-level transcript |
| `models list\|install parakeet --json` | speech model status and download |
| `measure face <video> --start --end --samples N` | face boxes (OpenCV Haar cascades), as fractions |
| `lint --json` | composition contract check after we write it |
| `snapshot --at t1,t2 --elements file.json --json` | frames plus the **measured box of every visible text element**: the basis of our layout check |
| `render --quality --workers -o out.mp4 --strict` | the final MP4 |
| `browser ensure\|path` | the Chrome it renders with |
| `telemetry disable\|status --json` | usage reporting off |
| `clean --global` | frame-cache and leftovers sweep (not wired in yet) |

### Caption support
The engine has no caption component we can use as-is: its skills give guidance (2–6-word
groups, one visible at a time, hard kill, never start at 0, fit text to width) and its `check`
command has a vertical safe band (y 288–1248, x 120–888). So captions are ours: grouping and
timing in `scripts/lib/captions.mjs`, markup and entrance animations in `compose.mjs`, styling in
the look's `look.css`. The engine's `check --safe-zone reels` band is stricter than the PRD's
table; we use the PRD's table (`config/safe-zones.json`) and verify with `snapshot` boxes.

### Things in the engine we deliberately do not use
- **`hyperframes auto`** ("effects and captions across a talking-head clip") sends the audio to
  HeyGen to transcribe (billed) and calls HeyGen's hosted models. That breaks the PRD's rule
  that nothing leaves the machine except Claude's own calls.
- **The HyperFrames Claude skills** (`/hyperframes`, `/hyperframes-cli`, `/media-use`, …; the
  PRD's `/hyperframes-core` and `/hyperframes-media` don't exist under those names). We drive the
  CLI directly from scripts, which is deterministic and testable. Installing their skills for end
  users would add competing "make a video" triggers. Recommendation: CLI only (decision 3 below).
- **Usage beacons**: the skills ask agents to run `npx hyperframes events`; we never do, and
  telemetry is off (decision 4).

## 2. Repo layout as built

The PRD's layout, with these changes. Approve or redirect:

| PRD | Built | Why |
|---|---|---|
| `skills/{reel-studio,install,look-builder,sort-footage,help}` | `reel-studio`, `install`, `look-builder` (placeholder) | sort-footage and help are v1.1 bonuses |
| `scripts/` | `scripts/rs.mjs` + `stages/` + `lib/` | one CLI that prints one JSON object per step; skills only ever call it |
| (none) | `config/engine.json`, `config/safe-zones.json` | engine pin, output targets, QA settings, per-platform safe zones in one place |
| `looks/<name>/look.json + look.css` | `looks/linen/` only | the other three looks are Milestone 3 |
| `tests/clips/ + tests/run.sh` | plus `tests/unit/` and `tests/e2e/run.mjs` | unit tests run in a second with no engine |
| `effects/`, `studio-web/` | not started | v1.1 |

Node, not Python, for every script: Node is already required by the engine, so it adds no
install step. Per-project state is plain files, as the PRD asks:
`project.json, transcript.json, cuts.json, edl.json, look.json, plan.json, plan.md,
comp/, qa/report.json, logs/, exports/`.

## 3. The test reel and timings

**Clip:** "WikipediansSpeak-Gautam John" (Wikimedia Commons, CC BY-SA 3.0), 1280x720 25 fps
VP9, 84.3 s, one speaker, plain wall, with fillers, a retake and false starts. Landscape on
purpose, to test reframing. Fetched by `tests/clips/fetch.sh`; not committed.

**Machine:** cloud container, 4-core Intel Xeon at 2.3 GHz, 15 GB RAM, **no GPU**, Linux,
Node 22.23, FFmpeg 6.1. Not the PRD's M1 reference machine; see the note under the table.

| Stage | What happened | Time |
|---|---|---|
| Ingest | copied with checksum before and after | 0.1 s |
| Normalise | face found in 156/169 samples; 9:16 crop centred on the face; scaled to 1080x1920 30 fps; loudness −18.8 → −14 LUFS; 360x640 analysis copy in the same pass | 48–51 s |
| Transcribe | Parakeet v3 on device, 219 words, verbatim (keeps "uh", "you know", "I I") | 12–15 s |
| Cut list | Natural 84.3 → 71.7 s automatically; with Claude's judgement (1 retake, 2 false starts, 2 tangents) 64.7 s; Tight 62.8 s | < 1 s |
| Cut | frame-exact edit (2151 frames for 71.7 s, audio to the sample) | 26–27 s |
| Plan | written by Claude: hook "Wikipedia shouldn't work. It does.", 1 section title, 9 highlights, 2 punch zooms, 2 caption spelling fixes | (judgement) |
| Preview | 3 stills + contact sheet | 7–10 s |
| Compose | composition written and linted | 0.7 s |
| Layout check | 62 captions and titles measured from real frames; face checked every 0.5 s of each one's time on screen | 22–26 s |
| Render | 64.7 s reel, 1080x1920 30 fps H.264 CRF 16 + AAC | **109 s** (3 workers) |
| Audio finish | −14.0 LUFS, −1.4 dBTP | 7 s |
| Deliver | MP4, SRT, cover JPG, post text, copied to Exports | 0.3 s |
| **Unattended total** (`rs auto`, rules-based plan) | 84 s clip → 71.8 s reel | **4 min 29 s** |

Render speed notes:
- The engine's `--workers auto` chose **one** worker on this machine: 253 s for the same reel.
  Benchmarks on a 10 s slice: 1 worker 48 s, 3 workers 25 s, 4 workers 26 s. We now use one
  worker per core, leaving one free, at most 4 (`config/engine.json` → `render`).
- "looks" quality (CRF 16, the engine's default) is visually lossless and 16% smaller than
  "delivery": 54 MB vs 64 MB for 65 s.
- On macOS with a GPU the engine turns on its experimental fast capture (about 2x, per its
  docs), and an M1 has 8 cores. We expect an M1 to beat these numbers, but **we haven't
  measured it**. The PRD target (a 60 s clip in under 4 minutes on an M1) needs one run on real
  hardware early in Milestone 2.

Readiness check: `doctor` 3 s; with the 10 s test video, 20 s.

## 4. Acceptance criteria

Tests: `npm test` (51 unit tests, about 1 s) and `bash tests/run.sh` (adds end to end per clip).
End to end on the one clip so far: **1 of 1 passes all 8 checks** (made, face and safe zones,
size, length, loudness, subtitles, caption word limit, original intact) in 4 min 18 s.

| PRD criterion | Status | Evidence |
|---|---|---|
| Original byte-identical (checksum test) | ✅ | `ingest.test.mjs` (hash and mtime unchanged, copy matches, no overwrite); `deliver` re-checks the hash (`original_intact: true`); e2e checks the Inbox file |
| Every reel passes safe-zone and face checks | ✅ | QA measures real boxes from `snapshot`; `layout-qa.test.mjs` covers the checks, zoom and time windows, plus a 60-trial property test that the composer's "clear" agrees with the checker |
| Captions within 80 ms at word level | ✅ for our timing; ⚠️ transcript accuracy | `captions.test.mjs`: every word shows within 80 ms of its transcript time (600 synthetic words, fast and slow). Parakeet's own word times are on an 80 ms grid; **checking them against hand-labelled audio is Milestone 2** |
| No caption over the look's max words or 2 lines | ✅ | grouping test; QA measures line count from the real box. Fixed a bug where folding a lone word gave 5-word captions in a 4-word look |
| Every decision point offers buttons | ✅ in the skill; ⚠️ live | `copy.test.mjs` checks the skill's three decisions and every stop has 2–4 buttons. A live run in Claude Code with the plugin installed is Milestone 2 |
| Failed render: one plain sentence + Try again; stack traces to logs only | ✅ | `errors.test.mjs` crashes a fake engine: one sentence, `try_again`, nothing internal on screen, stack in `logs/render.log`. Every error message in the scripts is tested to be one jargon-free sentence |
| Clean Mac install with only Allow clicks | ⏳ Milestone 4 | install skill and `setup` steps drafted and run here (Linux); no Mac available in this environment |
| Licences on file for fonts, sounds, music | ✅ | `LICENSES.md`, `NOTICE`; `licenses.test.mjs` fails if a look uses an unlisted font or sound. Sounds and music are synthesised by our code, so they are original |

## 5. Decisions for review

1. **Transcription: Parakeet v3 by default, whisper small.en as fallback.** Parakeet took 12–15 s
   for the 84 s clip; whisper took 90 s on its first run, though that includes building
   whisper.cpp (a warm whisper run wasn't timed). The deciding factor: Parakeet is verbatim, while
   whisper silently drops fillers and retakes, which are exactly what the cut list needs to see.
   Parakeet v3 also covers 25 European languages.
2. **Engine pin `hyperframes@0.10.46`**, installed per user into `~/.reel-studio/engine` by
   npm, not committed. Bump only after `doctor` and the test video pass.
3. **Don't install the HyperFrames Claude skills for end users**; the plugin drives the CLI.
4. **Telemetry off:** `HYPERFRAMES_NO_TELEMETRY=1` on every call, plus `telemetry disable`
   at setup (documented in README and the install skill).
5. **Own sound kit:** chimes, ticks, pops, whooshes and two music pads synthesised with FFmpeg on
   the person's machine. Nothing to license, about 5 KB of code. Real recorded SFX packs can come
   later.
6. **Layout is checked by measuring, not by estimating.** The composer places text with
   estimates; QA measures every caption and title in real frames, feeds the measured sizes back,
   and re-places only what failed (up to 3 times). It passed in one round on this reel.
7. **In-chat flow first** (AskUserQuestion), as the PRD says. Cowork vs Claude Code UX can't be
   judged from this environment; please try the skill in both.
8. **Plugin licence**: set to `UNLICENSED` as a placeholder. Please choose one.

## 6. Risks and gaps found

| Risk | Impact | Proposal |
|---|---|---|
| Fonts come from Google Fonts at first render | first reel needs internet; a request to Google; PRD wants fonts bundled | M2: bundle Inter and EB Garamond `.woff2` + OFL texts in `looks/linen/assets/fonts` with `@font-face` |
| GSAP loads from a CDN at render (as in the engine's own templates) | needs internet; licence terms to confirm for a paid product | M2: confirm the GSAP Standard licence fit, then vendor a pinned copy into the composition |
| Captions are not checked for legibility | white captions over a white wall or the source's bright outro would be hard to read (seen in the clip's last second) | M2: sample the picture behind each caption; fall back to a soft backing pill when contrast is low |
| Haar-cascade face boxes are generous (about 600 px wide) and miss some frames (13/169) | text sits lower than it needs to; a missed face falls back to the median face | acceptable for v1; try MediaPipe face detection in M2 if layouts feel cramped |
| The engine's frame cache grows in `/tmp` | disk use over many reels | run `hyperframes clean --global` after delivery (M2) |
| Rules-based plan (used by `auto` and tests) has a weak hook | only matters when Claude isn't writing the plan | expected; the skill always has Claude write the plan |
| One test clip | can't claim robustness yet | M2: 12 clips (list in `tests/clips/README.md`), exit at 8/12 |
| Windows untested | `npm` starts through `cmd /c`; paths handled with `node:path` | M4 |

## 7. Proposed Milestone 2 plan

1. Run the skill live in Claude Code with the plugin installed; fix flow and copy issues.
2. Measure on an M1: a 60 s clip in under 4 minutes.
3. Source the 12 test clips; make `tests/run.sh` report 8/12 or better.
4. Bundle fonts; vendor GSAP; add the caption contrast check; clean the engine cache.
5. Check transcript timing against a hand-labelled 60 s clip (target: 80 ms).
6. Look previews on the person's own frame for the look picker (needed once there are 4 looks).
