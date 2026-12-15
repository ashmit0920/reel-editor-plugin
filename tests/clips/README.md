# Test clips

Clips are downloaded by `fetch.sh` and never committed (`.gitignore` keeps them out).
`tests/run.sh` runs every clip here through the whole studio, unattended; `tests/e2e/run.mjs`
reports pass/fail per clip against the acceptance criteria.

## In the set

| File | What it tests | Source and licence |
|---|---|---|
| `wikipedians-speak-gautam-john.webm` | Landscape 1280x720 25 fps VP9 interview to vertical; face-centred crop; fillers ("uh", "you know"), a retake, a false start; burned-in title at the start and logo outro at the end | "WikipediansSpeak-Gautam John" by Subhashish Panigrahi, Wikimedia Commons, [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). Used unmodified as test input; reels made from it are adaptations under the same licence and are not distributed. |

## Wanted for Milestone 2 (target: 8 of 12 pass)

The PRD's exit test is 12 clips. Still to source (openly licensed, or recorded for us with a
release), each chosen to break something different:

1. Portrait phone clip, 1080x1920, HEVC, rotation metadata (iPhone default).
2. Variable frame rate phone clip (Android).
3. Dim room, low contrast face.
4. Bright background behind the speaker (caption legibility over white).
5. Speaker framed low in the frame, head near the bottom third.
6. Speaker who moves across the frame or leans in and out.
7. Fast talker (over 180 words a minute).
8. Strong non-US accent.
9. Background music under the speech.
10. Two people in frame.
11. Short clip (15–20 s).
12. Long clip (3–5 min).
