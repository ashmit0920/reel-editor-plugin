# Milestone 4 report: installer and polish

**PRD goal:** one-file install, a readiness check, a sample clip, plain-language errors and a
Windows guide. **Exit:** 9 of 10 testers install without help.

**Where it stands:** everything is built and tested here, on a pretend clean computer, with
**21 of 21 install checks passing**. The exit itself needs people: the tester kit is ready
(below), and no testers have run it yet. Two things could not be tested in this environment and
need a real Mac and a real Windows PC first (see "Not tested yet").

## What the person does

1. Downloads `reel-studio.zip` (4.1 MB, 100 files).
2. Opens the Claude desktop app and says "Install Reel Studio from my Downloads folder".
3. Clicks **Allow** or **Go ahead** at each step. Claude, following `INSTALL.md` at the top of
   the zip and then the install flow, does this:

| Step | Size | Skipped when |
|---|---|---|
| Copy Reel Studio from Downloads to `~/.reel-studio/plugin` | — | — |
| Helper program (Node.js 24.24.0 LTS) | ~50 MB | Node 22.19+ is already installed |
| Add Reel Studio to Claude (`claude plugin marketplace add` + `install`) | — | Cowork: uploaded under Customize › Plugins instead |
| Video tools (FFmpeg 9.1) | ~60 MB Mac, ~120 MB Windows | a working FFmpeg is already there |
| Video engine (HyperFrames 0.10.46, pinned) | ~150 MB | already at that version |
| Browser it makes videos with | ~150 MB | Chrome is found |
| Speech-to-text model (Parakeet) | ~640 MB | already downloaded |
| Engine usage reporting off; `~/Reel Studio` folders | — | — |
| 10-second test video, then "You're all set. A 60-second clip takes about N minutes to make on this computer." | — | — |
| Offer: **Try the sample clip** | — | there are clips in the Inbox |

Nothing needs an administrator password, Homebrew, winget or `sudo`. Everything goes into
`~/.reel-studio` (programs) and `~/Reel Studio` (clips and reels).

## What was built

**No-admin runtime.** `config/runtime.json` pins the official Node LTS build for six kinds of
computer (Mac Apple silicon and Intel, Windows x64 and Arm, Linux x64 and Arm) and FFmpeg 9.1
for five of them (Windows on Arm uses the x64 FFmpeg, which Windows 11 runs through emulation).
Each pin has a SHA-256. I checked every one against its publisher's own checksum file:
nodejs.org's SHASUMS256.txt, Martin Riedl's `.sha256` files for macOS and Linux, and gyan.dev's
for Windows, whose GitHub mirror gives the same file.
- `scripts/bootstrap.sh` and `bootstrap.ps1` run before any Node exists. They use a Node that is
  already there if it is new enough. Otherwise they download the pinned build with curl, check
  its checksum, and unpack it. A test keeps their pins in step with `runtime.json`.
- `setup tools` fetches FFmpeg the same way and unpacks it with our own small zip reader
  (`scripts/lib/zip.mjs`), because unzip tools differ between Mac, Windows and Linux. Files
  move into place only once every one has passed its check. A download that doesn't match is
  deleted and the install stops with "A download didn't match what I expected, so I stopped to
  keep your computer safe; try again later." Other mirrors are not tried after a mismatch.
- `scripts/rs` (macOS and Linux) and `scripts/rs.cmd` (Windows) launch the studio with our own
  Node first, then a system Node 22.19+. With neither, they print a plain "needs setup" answer.
  The skills now call the launcher, and every process the studio starts finds our own FFmpeg
  first.
- `setup engine` now runs npm through the Node that runs the studio, so it works with no system
  Node and no shell.

**Readiness check.**
- The test video now uses the engine's own copy of GSAP, so the check needs no internet.
- The test-video time sets the time estimate. On this machine the test video takes 20 s and a
  reel takes about 3.8× the clip's length (the Milestone 3 average), so a computer twice as slow
  gets twice the estimate.
- The check remembers which version it last tested, in `~/.reel-studio/machine.json`. After an
  update, the studio makes one fresh test video before carrying on, which is the PRD's "run the
  doctor check and test render on every update".
- Every fix line is now plain and points to setup ("Run the setup again; it adds the video
  tools."), with no package names or paths.

**Sample clip.**
- `samples/sample-clip.mp4` is 32 s of one person talking to camera, with one cutaway, at
  1280x720 and 3.2 MB.
- It is the opening of NASA's "Back to School Message from Megan McArthur", credited in
  `samples/README.md` and `LICENSES.md`.
- `rs sample` puts it in the Inbox as "Sample clip.mp4" and never overwrites a file. The studio
  offers **Try the sample clip** when the Inbox is empty.

**One-file package.**
- `scripts/build-package.mjs` makes `dist/reel-studio.zip`. Everything sits at the top level,
  with INSTALL.md first and the launchers kept startable.
- It leaves out tests, clips and reports.
- It refuses to build anything that would break Cowork's upload: over 200 MB, 5,000 files or
  more, a top-level `bin/`, or more than one plugin manifest.
- `claude plugin validate` passes on both the repo and the unzipped package.

**Plain-language errors.**
- A new test checks every message the studio can show, 53 of them, multi-line ones included.
  Each must be one sentence of at most 120 characters, with no jargon (FFmpeg, Node.js, npm,
  render, checksum and so on), no paths, and a code.
- One message failed and was fixed: the engine's "answer I couldn't read" message now offers a
  retry and has a code.
- `docs/user/troubleshooting.md` covers every code, grouped by setup, adding a clip, making a
  reel and looks, with what to do for each. The test fails if a new code isn't in the guide.

**Guides** (shipped inside the zip, in `docs/user/`):
- `install-mac.md` and `install-windows.md`, the PRD's Windows guide. The Windows guide covers
  Git for Windows (which Claude Code may ask for), Windows Security scans, firewall prompts,
  Arm laptops and a by-hand fallback for locked-down PCs.
- `troubleshooting.md`.
- `faq.md`, which includes privacy, the telemetry opt-out the PRD asked to document, time
  expectations, updates and offline use.

**Install skill rewritten** around this flow:
- helper program first;
- one question for everything that downloads, listing only what is missing, with sizes;
- the order tools, engine, browser, speech, telemetry, workspace;
- then the test video with the time estimate, and the sample offer.

## Tests

| What | Result |
|---|---|
| Unit tests (`npm test`) | **196 of 196 pass** (109 at Milestone 3). New: install (20), readiness and sample (6), package (6), plain errors (55, one per message plus a guide check) |
| Clean-install walk (`tests/e2e/clean-install.mjs`) | **21 of 21 pass**, about a minute |
| In-chat flow walk (`tests/e2e/flow.mjs`) | **51 of 51 checks pass**, 52 commands, 9 minutes (as at Milestone 3: nothing in making a reel regressed) |
| `claude plugin validate .` | passes |

**The clean-install walk** builds the package and runs the INSTALL.md steps in a fresh home
folder, with a PATH holding only basic system tools (no Node, no FFmpeg). It checks:
- the launcher asks for setup in plain words;
- `bootstrap --check` downloads nothing;
- a tampered Node download is refused and leaves nothing behind;
- Node installs;
- the readiness check runs on it and names the missing video tools with a plain fix;
- a tampered FFmpeg download is refused;
- FFmpeg installs, and a second run skips it;
- the browser, telemetry and folders steps work;
- the readiness check is green, the test video comes out (19.4 s) and the estimate reads "A
  60-second clip takes about 4 minutes to make on this computer.";
- no re-test is asked for until the next update;
- the sample lands in the Inbox;
- the real `claude` program validates the unzipped folder, adds it as a marketplace and
  installs `reel-studio@reel-studio`.

## Not tested yet (needs a real computer)

1. **Real downloads running on a real Mac and Windows PC.** This environment's safety rules
   stopped me from running programs downloaded from the internet. Both walks therefore use
   stand-in downloads that I made myself: the same layout and the same checksum checks, handing
   over to this machine's own Node and FFmpeg. What is verified: the real files' checksums
   match their publishers, and the real zips contain exactly the files the installer takes. What
   is not verified: that the downloaded Node and FFmpeg start on macOS (Gatekeeper should not
   block them, because files fetched by curl don't get the "downloaded from the internet" flag,
   but this needs checking) and on Windows (Defender or SmartScreen).
2. **`bootstrap.ps1` and `rs.cmd` have never run.** This container has no PowerShell or cmd.
   They are written carefully and checked for pins and line endings, but a Windows run comes
   before testers.
3. **Cowork.** The PRD's "Cowork vs Claude Code" question is still open. Cowork may run commands
   in a sandbox rather than on the person's computer. If so, the downloads, `~/Reel Studio` and
   the speed estimate would live inside that sandbox. You said you would try both. The Code tab
   path is the one tested here.
4. **The "9 of 10 testers" exit.** The tester kit is ready:
   - `docs/tester-kit.md`: who to recruit, the two things to send, how to watch without
     helping, what counts as a pass.
   - [Reel Studio install tests](https://claude.ai/artifact/13rPMbRoVaBZCAnacC5M9y): a sheet with
     one row per tester and dropdowns for computer, Claude tab and outcome. The top rows count
     "installed without help" and "green at the end" against the 9 of 10 goal. It is private to
     you until you share it.

## Open questions and flags

- **Sample clip rights.** NASA video is generally free of US copyright, but NASA's guidelines
  limit commercial use of identifiable people and the NASA insignia, both of which are in this
  clip. It is fine for testing. Before sale, replace it with a clip we film ourselves, with a
  signed release.
- **Time estimate calibration.** It is based on one machine (this container). Testers' "made a
  reel" notes will show whether it holds on real Macs and PCs.
- **Updates.** An update is a new zip and the same sentence. INSTALL.md replaces the copy in
  `~/.reel-studio/plugin`, and the `claude plugin` update commands refresh the plugin. The first
  reel after an update makes the test video first. Updating in place is not yet tested.
- **Still open from Milestone 3:** plugin icon; plugin licence (still UNLICENSED); GSAP licence
  terms for a paid product; Marquee's dark box on 6 of 12 clips; the human judges for the looks.
- Version is now **0.4.0**.

## Next

Over to you for review. Before recruiting testers, I'd suggest one real run each on a Mac and a
Windows PC (about 20 minutes each), to clear points 1 and 2 above.
