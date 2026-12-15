---
name: install
description: Set up Reel Studio on this computer the first time, or repair it when the readiness check fails. Use when someone has just added Reel Studio, asks to set it up or install it, or when Reel Studio says something is missing.
---

# Set up Reel Studio

The person should only have to click Allow. Explain each step in one short line before running it,
ask before anything that downloads (with its size), and finish with a green light or the one thing
to fix, in plain words. No jargon (see the main studio's copy rules): say "the video engine", "the
speech-to-text model", "the browser it makes videos with".

Tool: `node "${CLAUDE_PLUGIN_ROOT}/scripts/rs.mjs" <command>` (if the variable is empty, the plugin
folder is two levels above this file's folder). Each command prints one JSON object with `ok`.

## Steps

1. **What's here already.** Run `doctor`. If `ready` is true and `speech_model` is ok, skip to
   step 4. Otherwise work through the failing checks in this order.

2. **Prerequisites (outside Reel Studio).**
   - **Node.js 22.19 or newer** (`node` check). On a Mac with Homebrew (`brew --version` works),
     offer **Install it for me** (`brew install node@22`) / **I'll do it myself**. Without Homebrew, send
     them to the official installer at nodejs.org (LTS) and wait for **Done, check again**.
     On Windows: `winget install OpenJS.NodeJS.LTS`.
   - **FFmpeg** (`ffmpeg` check). Mac with Homebrew: `brew install ffmpeg`. Windows:
     `winget install Gyan.FFmpeg`. Otherwise explain where to get it and wait for **Done, check
     again**.

3. **Reel Studio's own parts.** Ask once: "I'll download the video engine (about 150 MB), the
   browser it makes videos with if you don't have Chrome (about 150 MB) and the speech-to-text model
   (about 640 MB). Everything runs on this computer." **Go ahead (Recommended)** / **Not now**. Then run, with a
   status line before each:
   - `setup engine` — "Getting the video engine…"
   - `setup browser` — "Checking the browser it makes videos with…"
   - `setup speech` — "Downloading the speech-to-text model… (a few minutes)"
   - `setup telemetry` — turns the engine's usage reporting off (no question needed; mention it
     in one line: "I've turned off the engine's anonymous usage reporting.")
   - `setup workspace` — creates the Reel Studio folder in their home folder.

4. **Proof.** Run `doctor --test-render` ("Making a 10-second test video…"). If `ready` is true:
   "You're all set. Drop a clip into Reel Studio › Inbox and say 'make a reel'." Offer
   **Open the Inbox folder** (`open` it) / **Make a reel now** (switch to the studio) / **Later**.
   If something fails, give that check's `label` and `fix` in one sentence and offer
   **Try again** / **Stop for now**.

## Notes
- Never use `sudo`. Never change system settings beyond installing the two prerequisites.
- If a step fails twice, say so plainly, and that the details are saved for support in the
  Reel Studio folder.
