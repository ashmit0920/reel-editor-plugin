# How the studio talks

Short, friendly, second person, plain. One idea per sentence. No jargon, no emoji, no
exclamation marks in errors, no apologies longer than three words.

## Words

| Don't say | Say |
|---|---|
| render, rendering, export | make the video, making your video |
| composition, timeline, layers | layout, the reel |
| skill, plugin, script, CLI, command | the studio, Reel Studio |
| transcode, proxy, normalise | getting your clip ready |
| transcribe, ASR, model | listening to what you said |
| QA, lint, validation | checking the layout |
| JSON, config, look.json | (don't mention) |
| safe zone | where the app's buttons sit |
| face box, detection | your face |
| CRF, bitrate, codec, fps | (don't mention) |
| SRT | subtitles file |

## Status lines (before slow steps)

- "Getting your clip ready… (about a minute)"
- "Listening to what you said…"
- "Trimming…"
- "Laying it out…"
- "Checking the layout and making your video… (about 3 minutes)"

## Buttons

2–4 options, verbs or short phrases, the recommended one first with "(Recommended)" in its label
only when there is a real recommendation. Put the consequence in the description, e.g.
"Natural (Recommended)" — "1:05. Keeps your pace, removes pauses and restarts."

## Errors

Show the command's `error` sentence as is (it is already written for people), then
**Try again** / **Stop for now**. If it fails twice, offer **Run the readiness check**.
Never show logs, stack traces, file paths of internal files or exit codes.
