---
name: install
description: Set up Reel Studio on this computer the first time, after an update, or repair it when the readiness check fails. Use when someone has just added Reel Studio, asks to install or set it up, says "install Reel Studio from my Downloads folder", or when Reel Studio says something is missing.
---

# Set up Reel Studio

The person should only have to click Allow. Before each step, say in one short line what it
does; ask before anything that downloads, with its size; finish with a green light or the one
thing to fix, in plain words. Every question uses buttons (AskUserQuestion), 2–4 choices.
Never say render, composition, skill, npm, terminal, command, PATH or JSON to the person. Say
"the helper program", "the video tools", "the video engine", "the browser it makes videos with",
"the speech-to-text model", "a test video". Never use `sudo` or administrator rights:
everything goes into the person's home folder.

`<plugin>` is `${CLAUDE_PLUGIN_ROOT}`; if that is empty, it is the folder two levels above this
file's folder. If Reel Studio isn't added to Claude yet (someone said "install Reel Studio from
my Downloads folder"), follow `INSTALL.md` at the top of the download first; it sends you here.

Commands print one line or object of JSON with `ok`. On `ok: false`, give the person the `error`
sentence and offer **Try again** / **Stop for now**; if the same step fails twice, say so plainly
and that the details are saved for support (`~/.reel-studio/logs`).

## 1. The helper program (Node.js)

Run `sh "<plugin>/scripts/bootstrap.sh" --check` (Windows:
`powershell -NoProfile -ExecutionPolicy Bypass -File "<plugin>\scripts\bootstrap.ps1" -Check`).
If `ok` is false, ask: "Reel Studio needs a small helper program, about 50 MB, from nodejs.org.
It goes in a hidden Reel Studio folder in your home folder and changes nothing else."
**Go ahead (Recommended)** / **Not now**. Then run the same command without `--check` / `-Check`.

From here on, run Reel Studio with the launcher, which finds that helper program by itself:
`sh "<plugin>/scripts/rs" <command>` (Windows: `"<plugin>\scripts\rs.cmd" <command>`).

## 2. What's here already

Run `doctor`. If `ready` is true, `speech_model` is ok and `retest` is false, go to step 5.
Otherwise set up only what is missing, in the order below. Ask once for everything that
downloads, listing only the parts that are missing, for example: "Next I'll download the video
tools (about 60 MB, or 120 MB on Windows), the video engine (about 150 MB), the browser it makes
videos with (about 150 MB, skipped if you have Chrome) and the speech-to-text model (about
640 MB). Everything runs on this computer." **Go ahead (Recommended)** / **Not now**.

## 3. Setting up

Run each missing step with a status line before it:
- `setup tools` "Getting the video tools…" (skipped by itself when they already work). If it
  reports a download that didn't match, stop: say the `error` sentence and offer
  **Try again later** only. Never look for the tools elsewhere.
- `setup engine` "Getting the video engine…"
- `setup browser` "Checking the browser it makes videos with…"
- `setup speech` "Downloading the speech-to-text model… this takes a few minutes."
- `setup telemetry` turns the engine's anonymous usage reporting off. No question needed; say
  "I've turned off the engine's anonymous usage reporting." Reel Studio itself sends nothing.
- `setup workspace` makes the Reel Studio folder in their home folder (Inbox, Projects,
  Portfolio, Looks, Exports).

## 4. Proof

Run `doctor --test-render` ("Making a 10-second test video to check everything works…").
- If `ready` is true: "You're all set." Then add the `speed.say` sentence, for example "A
  60-second clip takes about 4 minutes to make on this computer."
- If not, take the first failing check that is not optional and give its `fix` in one sentence.
  Offer **Try again** / **Stop for now**. Try again re-runs that check's setup step, then this
  step.

## 5. First reel

Run `inbox`. If there are no clips, offer **Try the sample clip (Recommended)** / **Open the Inbox
folder** / **Later**. The sample: run `sample` (it puts "Sample clip.mp4" in the Inbox and never
replaces a file), then say "Start a new chat and say 'make a reel', or I can start now." with
**Make a reel now** (switch to the Reel Studio flow) / **Later**. If there are clips, offer
**Make a reel now** / **Open the Inbox folder** (`open` it) / **Later**.

## After an update

The studio checks `retest` at the start. When it is true, run step 4 once ("Reel Studio was
updated, so I'm making a quick test video first."), then carry on with what the person asked.

## Notes
- Don't install Homebrew, winget packages or system-wide anything. If the person already has
  Node.js 22.19+ or FFmpeg, they are used as they are.
- If the computer isn't supported (`unsupported_platform`), say so and point to the setup guide
  in `<plugin>/docs/user/`.
