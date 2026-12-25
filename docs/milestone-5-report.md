# Milestone 5 report: v1.1 bonuses

**PRD goal:** effects board, footage sorter, help skill, batch mode, local studio page.
**Exit:** features shipped with docs.

**Where it stands:** all five are built, documented and tested here. Version is now **0.5.0**.
The guide for people is [user/features.md](user/features.md).

## What was built

| Feature | What the person does | What's behind it |
|---|---|---|
| **Many clips, one look** | "Make reels from all my clips". Picks one look and one cut, approves every plan in one table, leaves it running | `skills/batch`, `scripts/stages/batch.mjs`. Up to 50 clips. A clip that fails is named with a plain reason and the rest carry on. A stopped batch resumes where it was |
| **Effects board** | Finds one of 60 effects, presses Copy, pastes `use effect: hook-underline-swipe` to Claude | `effects/<id>/`, `effects/manifest.json`, `effects/board.html` (opens with a double click). 12 each for creators, coaches, YouTube, brands and UGC, and niches |
| **Footage sorter** | "Sort my footage folder". Sees a table of new names and folders, approves it | `skills/footage-sorter`, `scripts/stages/sorter.mjs` |
| **Help and reel review** | Asks a question, or "review my reel" | `skills/help`, answering from `docs/user`; `rs review` checks a finished video against its look's checklist (up to 15 items) |
| **Studio page** | "Open the studio page": reels, looks on their own frame, plan, video, effects, help | `studio/`, `scripts/studio-server.mjs`. Buttons write `next-action.json` and copy a sentence to paste |

Details worth knowing:

- **Effects take the reel's look.** Colours and lettering come from it. Opening and closing effects
  replace the look's own cards; titles and callouts go through the same face and app-button checks
  as everything else. An effect with no clear spot is left off, and Claude says so.
- **The sorter can't move anything by accident.** Applying needs a code that belongs to the exact
  table shown; change one name and the old OK stops working. It never replaces a file, writes the
  undo log before each move, and refuses a home folder, a whole disk or Reel Studio's own folders.
- **The studio page is private to the computer.** It listens on 127.0.0.1 only, needs a one-time
  key, refuses requests from other sites, serves only a fixed list of files, and closes after 20
  idle minutes. Notes it leaves are limited to the buttons it has.
- **Nothing was copied.** All 60 effects were drawn for this project, with drawn stand-in people in
  the previews. They are logged in `LICENSES.md`.
- **Fixed on the way:** two clips with the same name could overwrite each other in Exports. Names
  are now unique across all reels.
- **Also fixed: sound on short, peaky clips.** The first 10-clip run found one video 4 dB too quiet
  with clipped peaks, and one 1 dB too quiet. This affected single reels too. The finishing step
  now uses one gain and a limiter, and measures until it lands; a test covers it.

## What was tested

| Check | Result |
|---|---|
| Unit tests (196 at the end of Milestone 4; new: every effect, batch, sorter, studio page, review, copy) | 332 of 332 pass |
| A reel with 7 effects, checked, made and reviewed | passes; review rightly says 7 is too many |
| All 51 effects that sit in a spot on screen, measured in all four looks | 0 bigger than the room they ask for |
| A real 3-clip batch, one of them a broken file | 2 made, 1 reported: "I couldn't open that file as a video." |
| A real 10-clip batch of 10-second excerpts (`tests/e2e/batch.mjs`) | 10 of 10 made in 7 min 42 s: same look, cut and closing line, -14.1 to -14.3 LUFS, originals untouched |
| Sorting a real test folder, then undoing it | 7 files and a companion file moved; after undo every file identical |
| The studio page in a browser, wide and phone size, light and dark | 11 of 11 |
| The Milestone 2 to 4 studio flow, walked again | all checks pass, 52 commands (run before the sound fix below; the 10-clip batch ran after it) |
| The install, on the pretend clean computer | 21 of 21 |
| Package | 5.4 MB, 360 files (Cowork's limits: 200 MB, 5,000 files) |

## Not tested, and limits

1. **Claude following the new skills in a live chat.** The commands were run exactly as the skills
   say, but nobody has yet talked to Claude in the app and watched it use them.
2. **Mac, Windows and Cowork.** Everything here ran on Linux. The studio page needs a browser on
   the same computer as Claude, so it may not open in Cowork; the skill then does everything in the
   chat. The sorter in Cowork can only reach folders you share with it.
3. **Batch plans need Claude.** With no one writing the plans, the opening line is just the
   first full sentence, and it shows. The skill tells Claude to write each one.
4. **Sorter guesses are only a start.** It tells talking heads by faces and voice; Claude looks at
   pictures of each file to decide. It was tried on a small folder of 7 files, not a real camera roll.
5. **"Files stay on the computer" has one exception, stated in the guides:** Claude sees small
   still pictures from the files in order to name them.
6. **Effects without a card behind them** (such as the rolling number's small label) can be harder
   to read over a busy shirt or background. Card styles are safer there.
7. **One clip per reel.** Joining several clips into one reel is still not a feature. You asked
   about it; it isn't in the PRD, and would be a good candidate for the next version.

## Still open from earlier milestones

- Milestone 3: people judging the looks.
- Milestone 4: 9 of 10 testers installing without help, after one real run each on a Mac, a Windows
  PC and Cowork.
- Before selling: a sample clip of our own in place of NASA's, the plugin licence, GSAP's licence
  terms, an icon.

## Next

Over to you for review. The PRD's remaining item is the v1.2 Codex version. I'd do the real Mac,
Windows and Cowork runs first, because they could change how the studio page and sorter work.
