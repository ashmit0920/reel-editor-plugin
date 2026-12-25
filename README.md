# Reel Studio

A Claude plugin that turns a raw talking-head clip into a finished, captioned 1080x1920 reel with
buttons instead of prompts. Built on the open-source [HyperFrames](https://github.com/heygen-com/hyperframes)
engine (Apache-2.0); everything is made on the person's own computer.

**Status: Milestone 5 (v1.1 bonuses) — in review.** See
[docs/milestone-5-report.md](docs/milestone-5-report.md), [docs/milestone-4-report.md](docs/milestone-4-report.md), [docs/milestone-3-report.md](docs/milestone-3-report.md),
[docs/milestone-2-report.md](docs/milestone-2-report.md) and, for the engine spike,
[docs/spike-report.md](docs/spike-report.md).

## Install

One file: `node scripts/build-package.mjs` makes `dist/reel-studio.zip` (about 4 MB). The person
downloads it, opens the Claude desktop app and says "Install Reel Studio from my Downloads
folder"; [INSTALL.md](INSTALL.md) (at the top of the zip) walks Claude through the rest, asking
before each download. Nothing needs administrator rights: if the computer has no Node.js 22.19+
or FFmpeg, pinned official builds are fetched into `~/.reel-studio/runtime` and checked against
SHA-256s fixed in [config/runtime.json](config/runtime.json). In Cowork, upload the zip under
Customize › Plugins. Guides for people: [docs/user/](docs/user/) (Mac, Windows, troubleshooting,
FAQ).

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

Also in v1.1: **many clips in one look** (`skills/batch`), an **effects board** of 60 pieces
inserted by tag (`effects/`), a **footage sorter** that moves nothing until approved and can undo
everything (`skills/footage-sorter`), **help and reel review** grounded in `docs/user`
(`skills/help`), and a **studio page** on 127.0.0.1 (`studio/`). What each does, for people:
[docs/user/features.md](docs/user/features.md).

## Layout

```
.claude-plugin/       plugin.json, marketplace.json
skills/
  reel-studio/        the studio flow (SKILL.md) + references: cuts, plan, copy
  install/            first-time setup and repair
  look-builder/       the person's own looks: from their reels, a reel they like, or saved changes
  batch/              many clips in one look
  footage-sorter/     look at, name and file a folder of footage, with undo
  help/               answers from docs/user; reviews a finished reel
scripts/
  rs.mjs              one command line for every step; prints one JSON object
  rs, rs.cmd          launchers that find our own Node first (macOS/Linux, Windows)
  bootstrap.sh/.ps1   fetch the pinned Node into ~/.reel-studio/runtime when there is none
  build-effects.mjs   makes effect previews, effects/manifest.json and effects/board.html
  studio-server.mjs   the studio page's server (127.0.0.1, one-time key)
  build-package.mjs   makes dist/reel-studio.zip and checks Cowork's limits
  stages/             ingest, normalise, transcribe, cuts, plan, compose, preview, qa,
                      render (+deliver), look-previews, looks (save as my look),
                      builder (study reels, make a look), doctor, setup, auto
  lib/                cut maths, caption grouping, layout and face zones, face finding,
                      contrast, colour, time map, sound kit, looks and quick changes,
                      engine wrapper, media helpers
config/               engine.json (pinned engine, targets), safe-zones.json (per platform),
                      runtime.json (pinned Node and FFmpeg downloads with SHA-256s)
samples/              the sample clip people can try first (credited in its README)
effects/              <id>/effect.json, effect.html, preview.mp4, preview.jpg; board.html
studio/               the studio page; tokens.css is shared with the effects board
looks/                linen, sticker, mono, marquee: look.json + look.css each
fonts/                8 OFL families from Fontsource, shared by every look (catalog.json)
models/yunet/         face-finding model (MIT), run on the engine's OpenCV
tests/                unit/ (node:test); e2e/ run.mjs (12 clips), timing.mjs (word times),
                      flow.mjs (the in-chat flow), clean-install.mjs (install on a pretend
                      clean computer); clips/ (fetched, not committed); run.sh
docs/                 milestone reports; user/ (guides shipped in the zip); tester-kit.md
INSTALL.md, LICENSES.md, NOTICE
```

## Developing

Needs Node 22.19+, FFmpeg, and the engine:

```
node scripts/rs.mjs setup tools       # FFmpeg, only if there's no working one
node scripts/rs.mjs setup engine      # hyperframes@0.10.46 into ~/.reel-studio/engine
node scripts/rs.mjs setup speech      # on-device speech model (~640 MB)
node scripts/rs.mjs setup workspace
node scripts/rs.mjs doctor --test-render
npm test                              # unit tests, about a second
bash tests/run.sh                     # unit + every clip in every look (hours); LOOKS="mono" for one
node scripts/rs.mjs auto "<clip>" --look sticker   # the whole studio, unattended (rules-based plan)
node tests/e2e/run.mjs --look mono    # every test clip in one look
node tests/e2e/batch.mjs              # 10 short clips through one real batch (about 10 min)
node tests/e2e/clean-install.mjs      # the install flow on a pretend clean computer (1 min)
node scripts/build-effects.mjs        # after changing an effect: previews, manifest, board
node tests/e2e/effect-sizes.cjs       # do effects fit the room they ask for, in every look
node scripts/build-package.mjs        # dist/reel-studio.zip
```

Environment: `REEL_STUDIO_HOME` (workspace, default `~/Reel Studio`), `REEL_STUDIO_STATE`
(default `~/.reel-studio`: logs, speed), `REEL_STUDIO_RUNTIME` (our Node and FFmpeg),
`REEL_STUDIO_ENGINE_DIR`, `REEL_STUDIO_HF_BIN`, `REEL_STUDIO_CACHE`, `REEL_STUDIO_VERBOSE=1`
(logs to stderr too). Test-only: `REEL_STUDIO_RUNTIME_CONFIG`, `REEL_STUDIO_NODE_URL` with
`REEL_STUDIO_NODE_SHA256`, `REEL_STUDIO_IGNORE_SYSTEM_NODE`.
The engine's usage reporting is off for every call (`HYPERFRAMES_NO_TELEMETRY=1`) and switched
off for good by `setup telemetry`.

Not affiliated with Yanny Studio; names, looks, copy and assets here are original.
