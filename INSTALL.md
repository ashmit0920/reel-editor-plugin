# Installing Reel Studio

**For people:** open the Claude desktop app and say:

> Install Reel Studio from my Downloads folder

Claude does the rest and asks before each download. You only click **Allow**. It takes about
10–20 minutes, mostly downloading (about 1 GB in total, about 2 GB of space once installed).
Everything stays on your computer. Step-by-step guides for Mac and for Windows are in
`docs/user/`.

---

**For Claude.** Follow these steps in order. Keep each message to the person short and plain:
no file paths unless they ask, and never the words "render", "composition", "skill", "npm",
"terminal" or "command". Before each step that downloads something, say what it is and how big,
and ask with buttons: **Go ahead (Recommended)** / **Not now**. Never use `sudo` or administrator
rights; everything goes into the person's home folder.

Throughout, `<home>` is the person's home folder (`$HOME` on macOS and Linux, `%USERPROFILE%` on
Windows) and `<pkg>` is `<home>/.reel-studio/plugin`.

1. **Find the download.** Look in `<home>/Downloads` for `reel-studio.zip`, or for a
   `reel-studio` folder that holds this file (Safari unzips downloads by itself). If there are
   several, use the newest. If there is none, ask the person to download Reel Studio again and
   offer **I've downloaded it** / **Stop for now**.

2. **Put it somewhere safe.** The Downloads folder gets tidied, so copy Reel Studio to `<pkg>`
   (replace an older copy if there is one). From the zip: on macOS
   `ditto -x -k "<zip>" "<pkg>"`, on Windows `tar -xf "<zip>" -C "<pkg>"` (create `<pkg>` first),
   on Linux `unzip -q -o "<zip>" -d "<pkg>"`. From a folder: copy its contents. Check that
   `<pkg>/.claude-plugin/plugin.json` exists.

3. **The helper program (Node.js, about 50 MB).** Reel Studio runs on Node.js. Run the check:
   macOS/Linux `sh "<pkg>/scripts/bootstrap.sh" --check`; Windows
   `powershell -NoProfile -ExecutionPolicy Bypass -File "<pkg>\scripts\bootstrap.ps1" -Check`.
   It prints one line of JSON. If `ok` is true, a good one is already there: move on. If not,
   ask ("Reel Studio needs a small helper program, about 50 MB, from nodejs.org. It goes in a
   hidden Reel Studio folder in your home folder and doesn't change anything else.") and run the
   same command without `--check` / `-Check`. On `ok: false`, tell the person the `error`
   sentence and offer **Try again** / **Stop for now**.

4. **Add Reel Studio to Claude.** Run `claude plugin marketplace add "<pkg>"`, then
   `claude plugin install reel-studio@reel-studio`. (Updating from an older version:
   `claude plugin marketplace update reel-studio`, then
   `claude plugin update reel-studio@reel-studio`.) If the `claude` program isn't available
   here, ask the person to type these two lines into this chat, one at a time, and to tell you
   when done: `/plugin marketplace add <pkg>` and `/plugin install reel-studio@reel-studio`.
   In the Cowork tab, Reel Studio is added instead from Customize › Plugins › Upload plugin,
   choosing `reel-studio.zip`.

5. **Finish setting up.** Read `<pkg>/skills/install/SKILL.md` and follow it from its first step,
   using `<pkg>` as the plugin folder. It fetches the video tools, the video engine, the browser
   it uses and the speech-to-text model, makes the Reel Studio folder, makes a short test video,
   and offers a sample clip to try.

6. **Done.** Tell the person: "Reel Studio is ready. Start a new chat and say 'make a reel'."
