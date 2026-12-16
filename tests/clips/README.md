# Test clips

Twelve clips, each chosen to break something different. `fetch.sh` downloads them and
`derive.mjs` makes the edge cases no openly licensed footage provides; nothing here is committed
(`.gitignore` keeps the footage out). `tests/run.sh` runs every clip through the whole studio,
unattended; `tests/e2e/run.mjs` reports pass or fail per clip against the acceptance criteria.

All footage is used only as test input. Reels made from it are not distributed. NASA material is
used under NASA's media guidelines (not copyrighted in the US; no endorsement implied; NASA
insignia not used as a mark). Commons material keeps its CC licence; the derived clips below are
adaptations made for testing, credited here.

## The set

| # | File | What it tests (PRD list) | Source | Licence |
|---|---|---|---|---|
| 1 | `phone-portrait-rotated.mov` | Portrait phone clip: HEVC in a .mov, stored landscape with a rotation flag (iPhone default); Portuguese speech | Derived from "Dr Dráuzio ressalta a importância das vacinas para nossas crianças e jovens", Governo do Brasil, [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Dr_Dr%C3%A1uzio_ressalta_a_import%C3%A2ncia_das_vacinas_para_nossas_crian%C3%A7as_e_jovens_-_Governo_do_Brasil.webm): scaled to 1080x1920, turned and flagged, HEVC | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| 2 | `phone-vfr.mp4` | Variable frame rate (Android): frames dropped in an uneven pattern, original times kept | Derived from NASA "#AskNASA – What Is Artemis?" (NHQ_2019_0923), first 75 s | NASA media guidelines |
| 3 | `dim-room.mp4` | Dim room, low-contrast face: underexposed, flat, grainy | Derived from NASA "#AskNASA – How Are We Going To The Moon?" (NHQ_2019_1007, EP105), first 100 s | NASA media guidelines |
| 4 | `nasa-asknasa-astronaut.mp4` | Bright white set behind the speaker (caption legibility); music under the voice; social cards burned in; cuts between close and wide shots; 3 min 53 s | NASA "#AskNASA – How Can I Be An Astronaut?" (NHQ_2020_0302) | NASA media guidelines |
| 5 | `framed-low.mp4` | Speaker framed low: portrait, head in the lower third, empty space above | Derived from #7 below: scaled, cropped to portrait, padded above | NASA media guidelines |
| 6 | `nasa-iss-floating-qa.mp4` | Speaker who moves: an astronaut floating and drifting across the frame; space-station noise; long silences (nine pauses of 1–4.3 s between answers); 3 min | NASA "Expedition 66 Inflight with Virginia Western Community College" (iss066m260411809), 2:00–5:00 | NASA media guidelines |
| 7 | `fast-talker.mp4` | Fast talker: two astronauts answering questions, sped up 1.3x with the pitch kept (about 200 words a minute) | Derived from NASA "NASA Astronauts Wilmore and Williams News Conference" (2024-09-13), 10:00–11:32 | NASA media guidelines |
| 8 | `wikipedians-speak-gautam-john.webm` | Strong non-US accent (Indian English); landscape interview on a white wall; fillers, a retake, a false start; burned-in title and logo outro | "WikipediansSpeak-Gautam John" by Subhashish Panigrahi, [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:WikipediansSpeak-Gautam_John.webm) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| 9 | `nasa-asknasa-sun.mp4` | Long clip (5 min 35 s) with music under the voice and long stretches of animation with no face at all | NASA "#AskNASA – Is the Sun a ball of fire?" (NHQ_2020_0106) | NASA media guidelines |
| 10 | `nasa-christmas-crew.mp4` | Several people in frame (four to six crew), taking turns | NASA "Expedition 61 Christmas Message" (jsc2019m001205) | NASA media guidelines |
| 11 | `short-clip.mp4` | Short clip: 18 s | Derived from #12, 0:30–0:48 | NASA media guidelines |
| 12 | `nasa-megan-back-to-school.mp4` | One astronaut to camera with constant fan noise; opens on a different shot | NASA "Back to School Message from Megan McArthur" (jsc2022m000201) | NASA media guidelines |

NASA videos come from the NASA Image and Video Library (images.nasa.gov), "large" renditions.
Sources for derived clips are kept in `sources/` and are not run directly.

## Notes

- Clips 1, 3, 4 and 9 carry text burned in by their makers (captions, name straps, social
  cards). Reel Studio does not see burned-in text yet, so its captions can sit near or over it;
  raw phone footage rarely has any.

- Wikimedia limits how often it serves files to busy networks; if `fetch.sh` reports a Commons
  file as not fetched, run it again later. Everything already fetched is kept.
- How the set covers the PRD's list: lighting (dim #3, bright white set #4, ordinary indoor #8
  and #12); phone models (#1 iPhone-style rotated HEVC, #2 Android-style variable frame rate,
  both derived); framing mistakes (#5, and every landscape source); long silences (#6, and an
  11.9 s gap in #4); filler words (#8); non-native English (#8); 3 minutes or more (#4, #6, #9).
- Strong accents beyond #8, heavier filler words, a dim room shot for real, and real phone
  footage from two phones are still wanted; recorded clips with a written release would replace
  the derived ones.
