# Life, Subtitled (working title)

A set of photos turned into one short film scene, with a film grade and yellow subtitles.
This is a separate project from Reel Studio. It shares no code with it and isn't in its download package.

## Stories

| Story | Carousel | Reel |
|---|---|---|
| [Until Four](stories/until-four/STORY.md) | [9 slides, 1080×1350](stories/until-four/carousel) | [29 s, 1080×1920, silent](stories/until-four/reel.mp4) |

## Change a story and render it again

1. Edit the lines, crops (`cx`, 0 = left, 1 = right) or shot lengths in `stories/<name>/story.json`.
2. Run `./fetch_photos.sh stories/<name>` once. Source photos aren't kept in the repo.
3. Run `python3 render.py stories/<name>`. Add `carousel` or `reel` to make only one.

Needs Python with Pillow and NumPy, plus ffmpeg, jq, curl and the Inter Display font (set `FONT` to its path if it isn't found).
