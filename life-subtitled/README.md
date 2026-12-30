# Life, Subtitled (working title)

A set of photos turned into one short film scene, with a film grade and yellow subtitles.
This is a separate project from Reel Studio. It shares no code with it and isn't in its download package.

- [`web/`](web): the clickable phone demo
- [`stories/until-four/`](stories/until-four/STORY.md): the first story, as a [carousel](stories/until-four/carousel) and a [silent Reel](stories/until-four/reel.mp4)

## The web demo

- `web/`: the site itself, plain files with no build step
- `server/instructions.md`: **the instructions the AI follows when it writes.** Edit this to change how the lines sound
- `server/writer.mjs`: sends the photos to Gemini and checks what comes back
- `netlify/functions/write.mjs`: connects the two when hosted on Netlify

People can use the sample photos (lines written in advance, in `web/stories.js`) or 4 to 12 of their own, which Gemini writes for.
It can't make video yet.

### Try it on your computer

Needs Node 20 or newer and a Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey).

    GEMINI_API_KEY=your-key node server/dev.mjs

Without a key it still runs, with sample photos only.

### Put it online

Dragging the `web` folder onto a host gives you the sample version only. For AI writing, the server part has to be deployed too:

1. In Google AI Studio, turn on billing for the key's project and set a **monthly spend cap**. A movie costs roughly $0.08 to $0.12.
2. In Netlify, import this GitHub repo. Set the base directory to `life-subtitled` and pick the branch.
3. Under environment variables, add `GEMINI_API_KEY`. Never put the key in `web/`, which is public.
4. Deploy, open the site, and make one movie from your own photos.

The rate limit is 12 calls per address every 3 minutes. The spend cap is what really protects you if a post takes off.

Optional variables: `GEMINI_MODEL` (default `gemini-4-neon`) and `GEMINI_EFFORT` (default `low`; higher is slower, and Netlify stops a request after 60 seconds).
Neon only works with a paid key. Don't switch to a free key: on the free tier Google may use the photos to improve its products and have people review them.

### What happens to people's photos

- The browser makes small copies, without location data, and sends only those, plus the mood and the note.
- Our server passes them to Gemini and keeps nothing. Google may log them for a limited time to check for misuse.
- The full-size photos and the finished movie stay in the visitor's browser. They're cleared on the first visit after a day.
- Google's terms don't allow apps aimed at, or likely to be used by, under-18s. The site asks people to confirm their age, but nothing verifies it.

### Collect sign-ups in a Google Sheet

Until you do this the demo runs in preview mode: it sends nothing and tells people so.

1. Make a new Google Sheet, then choose Extensions > Apps Script.
2. Paste in `web/backend/google-sheet.gs`, save, pick `setup` in the toolbar and press Run. This adds three tabs: Summary, Signups and Events.
3. Choose Deploy > New deployment > Web app. Run as **Me**, access **Anyone**.
4. Copy the web app address into `endpoint` in `web/config.js` and upload that file again.
5. Go through the demo once with your own email, and check that a row appears in Signups.

Summary counts how many visitors reached each step. A visitor is one browser tab, with a random id. No photos, notes or line text are recorded. If you set the sheet up before AI writing was added, paste the script in again and run `setup` for the new Summary rows.

### Change the words

The sample movie's lines are in `web/stories.js`. How the AI writes is in `server/instructions.md`. The name on screen is in `web/config.js`.

## Render the carousel and Reel again

1. Edit the lines, crops (`cx`, 0 = left, 1 = right) or shot lengths in `stories/<name>/story.json`.
2. Run `./fetch_photos.sh stories/<name>` once. The original stock photos aren't kept in the repo.
3. Run `python3 render.py stories/<name>`. Add `carousel` or `reel` to make only one.
4. If you changed a crop, run `python3 web/build_photos.py stories/<name>` to update the demo's photos.

Needs Python with Pillow and NumPy, plus ffmpeg, jq, curl and the Inter Display font (set `FONT` to its path if it isn't found).
