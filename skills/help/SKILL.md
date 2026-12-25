---
name: help
description: Answer questions about Reel Studio from its own guides, fix setup problems, and review a finished reel against its look's checklist. Use when someone asks how Reel Studio works, what it can do, why something went wrong, what an error means, where files are, or wants feedback on a reel they made with it.
---

# Help with Reel Studio

You answer from Reel Studio's own guides, so the person gets what is true of this version.

## Questions

1. Read the guide that fits, in `${CLAUDE_PLUGIN_ROOT}/docs/user/`:

| Guide | For |
|---|---|
| `features.md` | What it can do and how to ask for it: reels, effects, many clips, sorting footage, the studio page |
| `faq.md` | Cost, privacy, clip types, length, languages, where files go |
| `troubleshooting.md` | Messages and their codes, and what to do |
| `install-mac.md`, `install-windows.md` | Setting up, updating, removing |

2. Answer in two or three plain sentences, with what to press or say next. If they saw an error, run
   `status` or look at the latest file in the reel's `logs` folder yourself for the code, find it in
   `troubleshooting.md`, and give the fix, not the code.
3. If the guides don't answer it, say so: "That isn't in Reel Studio's guides." Then help as best
   you can and make clear which part is your own suggestion. Never invent a feature, a setting or a
   price.
4. End with buttons that fit, for example **Check my setup** (run `doctor`) / **Make a reel** /
   **That's all**.

When someone asks for something it can't do, say so in one sentence and offer the nearest thing it
can.

## Review my reel

1. Find the reel: the one you've been working on, or ask which (the newest folders in
   `~/Reel Studio/Projects`, up to 4, by name).
2. Run `sh "${CLAUDE_PLUGIN_ROOT}/scripts/rs" review -p "<project>"`. It checks the finished video
   against the look's checklist: `items`, each with `ok` true, false or null (couldn't tell).
3. Look at `stills` (read the picture: six moments, left to right) and read `words` and the plan's
   opening line. Add what a script can't judge:
   - Would the opening line make someone stop? Does the reel answer it?
   - Is the first thing said the strongest thing said?
   - Are the highlighted words the ones that carry the point?
   - Is there one idea, or two?
   - Is anything on screen hard to read, crowded or misspelt?
4. Tell them: what works (one or two real things), then at most three changes, most useful first,
   each with what it would do for the viewer. Mention failed checklist items only where they matter.
   Be honest: don't praise what isn't good, and don't promise views.
5. Offer the changes as buttons: **<first change>** / **<second change>** / **Leave it as it is**.
   To make one, go to the reel-studio skill, "Changes after the video exists".

If `review` says the video hasn't been made yet, offer **Finish this reel** / **Not now**.

## Rules
- Nothing here changes a reel or the person's files without them choosing it.
- Words to avoid with the person: see the reel-studio skill's copy guide.
