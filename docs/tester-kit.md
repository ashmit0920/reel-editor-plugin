# Install test kit (Milestone 4 exit)

**Exit:** 9 of 10 testers install Reel Studio without help.
**Record results in:** the "Reel Studio install tests" sheet (one row per tester; the top rows
count "installed without help" and "green at the end" for you).

## Who

Ten people who have never used a terminal, on their own computers. Aim for at least six Macs
(both Apple silicon and Intel), three Windows 11 or 10 PCs, and one Windows-on-Arm laptop if
you can find one. Each needs the Claude desktop app with a Pro plan. Mix the Code tab and the
Cowork tab, about half each.

## What to send them

1. `reel-studio.zip` (build it with `node scripts/build-package.mjs`; it lands in `dist/`).
2. One line: "Download this file, open the Claude app and say: Install Reel Studio from my
   Downloads folder."

Nothing else: no guide, no screenshots. The test is whether those two things are enough.

## How to watch

Join a video call with screen sharing, or sit beside them. **Don't help.** If they ask you
something, answer "What would you try?" Count it as **Needed help** only if you had to tell them
what to do. If they stop trying, mark **Gave up** and then help them finish, so you still learn
what came after.

Write down:
- **Minutes to set up:** from opening Claude to "You're all set" (or giving up).
- **Where they got stuck:** the exact moment and what was on screen. Words they didn't
  understand count, even if they got past them.
- **Green at the end:** whether the readiness check ended with "You're all set".
- **Made a reel:** whether they made one (sample clip or their own) in the same sitting.
- **Notes:** anything else, especially any permission prompt that worried them, any word that
  read like jargon, and whether the time estimate it gave matched how long the reel took.

## After each session

Ask them for `~/.reel-studio/logs` (a zip of that folder) if anything went wrong, and the
answer to two questions: "What was confusing?" and "Would you have finished without me?"

## What counts as a pass

**Yes** in "Installed without help" means they reached "You're all set" without being told what
to do, even if it took a retry the app offered itself. 9 Yes out of 10 meets the exit.
