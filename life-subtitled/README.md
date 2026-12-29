# Life, Subtitled (working title)

A set of photos turned into one short film scene, with a film grade and yellow subtitles.
This is a separate project from Reel Studio. It shares no code with it and isn't in its download package.

- [`web/`](web): the clickable phone demo
- [`stories/until-four/`](stories/until-four/STORY.md): the first story, as a [carousel](stories/until-four/carousel) and a [silent Reel](stories/until-four/reel.mp4)

## The web demo

Plain files with no build step. To try it on your computer:

    cd web && python3 -m http.server 8000

What's real: playing the movie, editing lines, swapping lines, the three looks, and saving the finished images.
What isn't: the lines were written in advance (two moods, three versions of each line), it uses sample photos only, and it can't make video.
Photos and lines never leave the visitor's browser.

### Put it online

Upload the `web` folder to any static host, such as Netlify, Vercel, Cloudflare Pages or GitHub Pages.
`backend/` and `build_photos.py` don't need to be uploaded.

### Collect sign-ups in a Google Sheet

Until you do this the demo runs in preview mode: it sends nothing and tells people so.

1. Make a new Google Sheet, then choose Extensions > Apps Script.
2. Paste in `web/backend/google-sheet.gs`, save, pick `setup` in the toolbar and press Run. This adds three tabs: Summary, Signups and Events.
3. Choose Deploy > New deployment > Web app. Run as **Me**, access **Anyone**.
4. Copy the web app address into `endpoint` in `web/config.js` and upload that file again.
5. Go through the demo once with your own email, and check that a row appears in Signups.

Summary counts how many visitors reached each step. A visitor is one browser tab, with a random id. No line text is recorded.

### Change the words

Everything written for the movie is in `web/stories.js`. The name on screen is in `web/config.js`.

## Render the carousel and Reel again

1. Edit the lines, crops (`cx`, 0 = left, 1 = right) or shot lengths in `stories/<name>/story.json`.
2. Run `./fetch_photos.sh stories/<name>` once. The original stock photos aren't kept in the repo.
3. Run `python3 render.py stories/<name>`. Add `carousel` or `reel` to make only one.
4. If you changed a crop, run `python3 web/build_photos.py stories/<name>` to update the demo's photos.

Needs Python with Pillow and NumPy, plus ffmpeg, jq, curl and the Inter Display font (set `FONT` to its path if it isn't found).
