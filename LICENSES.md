# Licences and credits

Every font, sound and piece of music Reel Studio puts into a video, and every third-party
component it depends on, with its licence. `tests/unit/licenses.test.mjs` fails if a look uses a
font or sound that is not listed here.

## Video engine

| Component | Version | Licence | How it is used |
|---|---|---|---|
| HyperFrames (`hyperframes` on npm, github.com/heygen-com/hyperframes) by HeyGen | 0.10.46 (pinned in `config/engine.json`) | Apache-2.0 | Installed on the person's computer by the installer into `~/.reel-studio/engine`; not redistributed in this repository. See `NOTICE`. |
| GSAP (`gsap` 3.15.0), the copy HyperFrames ships inside its own package (`dist/vendor/npm/gsap@3.15.0`) | 3.15.0 | GSAP Standard "no charge" licence (gsap.com/standard-license) | Animation timing inside the layout. Each reel's folder gets a copy from the engine already installed on the person's computer, so no reel loads it from the internet (it falls back to cdn.jsdelivr.net only if that copy is missing). Not in this repository. **Open question for review:** confirm the licence terms fit a paid product. |
| Parakeet TDT 0.6B v3 (int8, via sherpa-onnx), downloaded by `hyperframes models install parakeet` | v3 | CC BY 4.0 (NVIDIA) | On-device speech-to-text. Not redistributed. |
| whisper.cpp `small.en` (fallback), downloaded by HyperFrames | — | MIT (code), MIT (OpenAI model weights) | Fallback speech-to-text. Not redistributed. |
| opencv.js 4.10.0 and its Haar face cascades, downloaded by HyperFrames | 4.10.0 | Apache-2.0 | Runs the face model below; the cascades are the fallback face finder. Not redistributed. |
| YuNet face detection model (`face_detection_yunet_2023mar.onnx`, from github.com/opencv/opencv_zoo) by Shiqi Yu | 2023mar | MIT | **Bundled:** `models/yunet/face_detection_yunet_2023mar.onnx` (232 KB, sha256 `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4`), licence text in `models/yunet/LICENSE`. Finds faces for framing and the face check. |
| FFmpeg (and FFprobe) | 9.1 (pinned in `config/runtime.json`) | LGPL-2.1+ / GPL-2.0+ depending on build (the pinned builds are GPL builds) | Used as it is if the computer already has a working one. Otherwise `setup tools` downloads the pinned build straight from its publisher (macOS and Linux: ffmpeg.martin-riedl.de; Windows: the gyan.dev "essentials" build, via its GitHub mirror) into `~/.reel-studio/runtime/ffmpeg`, after checking the SHA-256 fixed in `config/runtime.json`. Run as a separate program, never linked. Not redistributed in this repository or package; the Windows build's own licence file is kept next to it. |
| Node.js | 24.24.0 LTS (pinned in `config/runtime.json` and the bootstrap scripts) | MIT (Node.js), with bundled third-party licences | Used as it is if the computer has Node 22.19 or newer. Otherwise `scripts/bootstrap.sh` / `bootstrap.ps1` download the official build from nodejs.org into `~/.reel-studio/runtime/node`, after checking the SHA-256 from nodejs.org's SHASUMS256.txt. Not redistributed. |
| Chrome / Chrome for Testing, via the engine's browser setup | — | Chrome terms / BSD (Chromium) | Draws each frame. Not redistributed. |

## Sample clip

| File | Source | Licence | Notes |
|---|---|---|---|
| `samples/sample-clip.mp4` (32 s, 1280x720) | NASA, "Back to School Message from Megan McArthur" (jsc2022m000201), NASA Image and Video Library | NASA media usage guidelines (generally not subject to US copyright) | Credited in `samples/README.md`; no endorsement implied. **Replace with our own clip and a signed release before sale**: the guidelines restrict the NASA insignia and identifiable people in commercial use. |

## Effects

| Files | Source | Licence |
|---|---|---|
| `effects/*` (60 effects, their previews and the board) | Written for Reel Studio: HTML, CSS and GSAP timelines; previews made by `scripts/build-effects.mjs` on a plain drawn background, with no footage, pictures or logos | Our own; they use only the fonts below |

## Fonts

| Family | Used by | Licence | Source |
|---|---|---|---|
| Inter | Linen (captions), Marquee (labels) | SIL Open Font Licence 1.1 | Bundled: `fonts/inter/inter-latin{,-ext}-500-normal.woff2`, `fonts/inter/inter-latin{,-ext}-800-normal.woff2`, from `@fontsource/inter` 5.3.2 (Google Fonts build). Licence text: `fonts/inter/OFL.txt`. |
| EB Garamond | Linen (opening line, titles, highlighted words) | SIL Open Font Licence 1.1 | Bundled: `fonts/eb-garamond/eb-garamond-latin{,-ext}-400-italic.woff2`, from `@fontsource/eb-garamond` 5.3.1 (Google Fonts build). Licence text: `fonts/eb-garamond/OFL.txt`. |
| Playfair Display | Look builder (bold serif) | SIL Open Font Licence 1.1 | Bundled: `fonts/playfair-display/playfair-display-latin{,-ext}-700-normal.woff2`, from `@fontsource/playfair-display` 5.3.1 (Google Fonts build). Licence text: `fonts/playfair-display/OFL.txt`. |
| Fredoka | Sticker (captions, opening line) | SIL Open Font Licence 1.1 | Bundled: `fonts/fredoka/fredoka-latin{,-ext}-600-normal.woff2`, `fonts/fredoka/fredoka-latin{,-ext}-700-normal.woff2`, from `@fontsource/fredoka` 5.3.1 (Google Fonts build). Licence text: `fonts/fredoka/OFL.txt`. |
| Caveat | Sticker (handwritten accents) | SIL Open Font Licence 1.1 | Bundled: `fonts/caveat/caveat-latin{,-ext}-700-normal.woff2`, from `@fontsource/caveat` 5.3.1 (Google Fonts build). Licence text: `fonts/caveat/OFL.txt`. |
| Space Grotesk | Mono (captions, titles) | SIL Open Font Licence 1.1 | Bundled: `fonts/space-grotesk/space-grotesk-latin{,-ext}-500-normal.woff2`, `fonts/space-grotesk/space-grotesk-latin{,-ext}-700-normal.woff2`, from `@fontsource/space-grotesk` 5.3.1 (Google Fonts build). Licence text: `fonts/space-grotesk/OFL.txt`. |
| IBM Plex Mono | Mono (labels) | SIL Open Font Licence 1.1 | Bundled: `fonts/ibm-plex-mono/ibm-plex-mono-latin{,-ext}-500-normal.woff2`, from `@fontsource/ibm-plex-mono` 5.3.2 (Google Fonts build). Licence text: `fonts/ibm-plex-mono/OFL.txt`. |
| Anton | Marquee (captions, titles) | SIL Open Font Licence 1.1 | Bundled: `fonts/anton/anton-latin{,-ext}-400-normal.woff2`, from `@fontsource/anton` 5.3.1 (Google Fonts build). Licence text: `fonts/anton/OFL.txt`. |

Fonts live in one shared catalogue (`fonts/`, listed in `fonts/catalog.json`: only the weights
and styles the looks and the look builder use, Latin and Latin Extended). Each reel gets copies of
the files its look needs, declared with `@font-face` under our own name ("RS Inter"), so the
engine never fetches them: a reel works offline and makes no request to Google. The OFL allows bundling
and embedding; the fonts are not sold on their own and keep their names and licence texts.

## Sounds and music

All sounds and music are **original**, synthesised by `scripts/lib/sound.mjs` with FFmpeg's tone
generators on the person's computer. There are no samples, recordings or third-party sounds, so
nothing here needs a licence beyond this project's own.

| Name | Kind | Made from |
|---|---|---|
| chime | sound | three sine partials, soft echo |
| chime-low | sound | three lower sine partials, soft echo |
| tick | sound | short high sine |
| click | sound | filtered noise burst |
| pop | sound | pitch-swept sine |
| whoosh | sound | band-passed noise swell |
| riser | sound | rising sine sweep with noise |
| hit | sound | low sine thump with noise |
| pad-warm | music | Fmaj7, Am7, Dm9, Bbmaj7 pad, two crossfaded layers |
| pad-bright | music | Cadd9, G6, Am7, Fmaj9 pad, two crossfaded layers |
| pulse-minimal | music | 96 bpm: soft sine kick, off-beat noise tick, dark sustained chords |
| beat-drive | music | 112 bpm: sine kick on every beat, noise claps on 2 and 4, off-beat hats, pumping bass on A, F, C, G |
| pluck-bright | music | 104 bpm: plucked eighth-note arpeggios on C, G, Am, F, soft kick, light shaker |

## Test footage (not shipped)

`tests/clips/fetch.sh` downloads the twelve test clips and `tests/clips/derive.mjs` makes the
edge cases from them; none are committed or distributed, and reels made from them stay on the
test machine. Sources: the NASA Image and Video Library (used under NASA's media guidelines; no
endorsement implied) and Wikimedia Commons (CC BY-SA 3.0 and CC BY 3.0, credited per clip). See
`tests/clips/README.md` for each clip's source, licence and what was changed.
