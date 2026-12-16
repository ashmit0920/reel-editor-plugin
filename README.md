# Reel Studio

A Claude plugin that turns a raw talking-head clip into a finished, captioned 1080x1920 reel with
buttons instead of prompts. Built on the open-source [HyperFrames](https://github.com/heygen-com/hyperframes)
engine (Apache-2.0); everything is made on the person's own computer.

**Status: Milestone 3 (looks and builder) — in review.** See [docs/milestone-3-report.md](docs/milestone-3-report.md),
[docs/milestone-2-report.md](docs/milestone-2-report.md) and, for the engine spike,
[docs/spike-report.md](docs/spike-report.md).

## Install

In Claude Code (2.1.275 or later):

```
/plugin install reel-studio --marketplace ashmit0920/reel-editor-plugin
```

Then say "set up Reel Studio"; the install step checks FFmpeg, installs the engine and the speech
model, and makes the `~/Reel Studio` folders.

## How it works

Drop a clip into `~/Reel Studio/Inbox`, say "make a reel", and tap through a few choices: the
look, how tight the cut is, and the plan. Four looks come built in (Linen, Sticker, Mono,
Marquee); quick changes on the result screen (bigger captions, warmer or cooler colours, a new
highlight, calmer pace, less sound) can be saved as the person's own look, and the look builder
makes an original look from their own reels or a reel they like. Claude does the judgement (which take to keep, the
opening line, which words matter); scripts do everything that must be exact (framing, cutting,
caption timing, layout checks, the video itself).

```
Inbox clip ─ ingest ─ normalise ─ transcribe ─ cut list ─ look previews ─▶ [pick a look]
           ─▶ [Tight / Natural / Keep everything] ─ plan (Claude) + 3 stills ─▶ [Looks good / change]
           ─ compose ─ check face + safe zones (auto-fix ×3) ─ make video ─ deliver
           ─▶ [Done / Shorter / Bigger captions / More changes] ─▶ [Save as my look] [Next clip]
```

## Layout

```
.claude-plugin/       plugin.json, marketplace.json
skills/
  reel-studio/        the studio flow (SKILL.md) + references: cuts, plan, copy
  install/            first-time setup and repair
  look-builder/       the person's own looks: from their reels, a reel they like, or saved changes
scripts/
  rs.mjs              one command line for every step; prints one JSON object
  stages/             ingest, normalise, transcribe, cuts, plan, compose, preview, qa,
                      render (+deliver), look-previews, looks (save as my look),
                      builder (study reels, make a look), doctor, setup, auto
  lib/                cut maths, caption grouping, layout and face zones, face finding,
                      contrast, colour, time map, sound kit, looks and quick changes,
                      engine wrapper, media helpers
config/               engine.json (pinned engine, targets), safe-zones.json (per platform)
looks/                linen, sticker, mono, marquee: look.json + look.css each
fonts/                8 OFL families from Fontsource, shared by every look (catalog.json)
models/yunet/         face-finding model (MIT), run on the engine's OpenCV
tests/                unit/ (node:test); e2e/ run.mjs (12 clips), timing.mjs (word times),
                      flow.mjs (the in-chat flow); clips/ (fetched, not committed); run.sh
docs/                 spike-report.md, milestone-2-report.md, milestone-3-report.md
LICENSES.md, NOTICE
```

## Developing

Needs Node 22.19+, FFmpeg, and the engine:

```
node scripts/rs.mjs setup engine      # hyperframes@0.10.46 into ~/.reel-studio/engine
node scripts/rs.mjs setup speech      # on-device speech model (~640 MB)
node scripts/rs.mjs setup workspace
node scripts/rs.mjs doctor --test-render
npm test                              # unit tests, about a second
bash tests/run.sh                     # unit + every clip in every look (hours); LOOKS="mono" for one
node scripts/rs.mjs auto "<clip>" --look sticker   # the whole studio, unattended (rules-based plan)
node tests/e2e/run.mjs --look mono    # every test clip in one look
```

Environment: `REEL_STUDIO_HOME` (workspace, default `~/Reel Studio`), `REEL_STUDIO_ENGINE_DIR`,
`REEL_STUDIO_HF_BIN`, `REEL_STUDIO_CACHE`, `REEL_STUDIO_VERBOSE=1` (logs to stderr too).
The engine's usage reporting is off for every call (`HYPERFRAMES_NO_TELEMETRY=1`) and switched
off for good by `setup telemetry`.

Not affiliated with Yanny Studio; names, looks, copy and assets here are original.
