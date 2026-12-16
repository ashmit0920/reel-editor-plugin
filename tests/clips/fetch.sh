#!/usr/bin/env bash
# Download the test clips (none are committed), then derive the edge cases from them.
# Licences and credits: tests/clips/README.md. About 0.9 GB in all.
#   bash tests/clips/fetch.sh
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p sources
UA="ReelStudioTests/0.1 (test footage fetch)"
FAILED=()
NASA="https://images-assets.nasa.gov/video"

get() { # file url
  if [ -s "$1" ]; then echo "have $1"; return; fi
  echo "fetching $1"
  for i in 1 2 3 4; do
    if curl -fsSL -A "$UA" -o "$1.part" "$2"; then mv "$1.part" "$1"; return; fi
    sleep $((i * 5))
  done
  rm -f "$1.part"; echo "could not fetch $1" >&2; FAILED+=("$1")
}

excerpt() { # file url start seconds: only that stretch is downloaded (the server takes ranges)
  if [ -s "$1" ]; then echo "have $1"; return; fi
  echo "fetching $1 ($3s for $4s)"
  for i in 1 2 3 4; do
    if ffmpeg -nostdin -v error -y -ss "$3" -t "$4" -user_agent "$UA" -i "$2" -c copy -movflags +faststart -f mp4 "$1.part"; then mv "$1.part" "$1"; return; fi
    sleep $((i * 5))
  done
  rm -f "$1.part"; echo "could not fetch $1" >&2; FAILED+=("$1")
}

nasa() { # id: the "large" (about 5 Mbps) rendition of a NASA library video
  local enc; enc=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1]))' "$1")
  echo "$NASA/$enc/$enc~large.mp4"
}

# ---- Real clips, used as they are --------------------------------------------------------
# Landscape interview, plain white wall, Indian English, a retake and fillers, burned-in title and outro. 84 s.
get wikipedians-speak-gautam-john.webm "https://upload.wikimedia.org/wikipedia/commons/transcoded/5/55/WikipediansSpeak-Gautam_John.webm/WikipediansSpeak-Gautam_John.webm.720p.vp9.webm"
# One astronaut to camera on the space station: fan noise throughout, opens on a different shot. 84 s.
get nasa-megan-back-to-school.mp4 "$(nasa jsc2022m000201-Megan_Back_to_School_1080p)"
# Studio Q&A on a bright white set, music under the voice, social-media cards burned in. 3 min 53 s.
get nasa-asknasa-astronaut.mp4 "$(nasa "NHQ_2020_0302_AskNASA - How can I be an Astronaut")"
# Four to six crew in frame at once, taking turns to speak. 2 min 32 s.
get nasa-christmas-crew.mp4 "$(nasa jsc2019m001205_Expedition_61_Christmas_Message_MP4)"
# An astronaut floating in weightlessness, drifting across the frame while answering. 3 min of a 20 min call.
excerpt nasa-iss-floating-qa.mp4 "$(nasa iss066m260411809_Expedition_66_Inflight_Virginia_Western_Community_College_220210)" 120 180
# Long explainer with music: long stretches of animation with no face at all. 5 min 35 s.
get nasa-asknasa-sun.mp4 "$(nasa NHQ_2020_0106_AskNASA)"

# ---- Sources for derived clips (tests/clips/sources/, not run directly) --------------------
# Portrait 720x1280 public-service message in Portuguese.
# (The 720p rendition Commons makes is the original's own size and is served more reliably.)
DRAUZIO="Dr_Dr%C3%A1uzio_ressalta_a_import%C3%A2ncia_das_vacinas_para_nossas_crian%C3%A7as_e_jovens_-_Governo_do_Brasil.webm"
get sources/drauzio-portrait.webm "https://upload.wikimedia.org/wikipedia/commons/transcoded/7/76/$DRAUZIO/$DRAUZIO.720p.vp9.webm"
excerpt sources/asknasa-artemis.mp4 "$(nasa "NHQ_2019_0923_AskNASA - What is Artemis")" 0 75
excerpt sources/asknasa-ep105.mp4 "$(nasa "NHQ_2019_1007_AskNASA EP105 Lindsay Aitchison")" 0 100
excerpt sources/news-conference.mp4 "$(nasa NASA_Astronauts_Wilmore_and_Williams_News_Conference_240913_2057077)" 600 92

# ---- Derived edge cases --------------------------------------------------------------------
node derive.mjs
if [ ${#FAILED[@]} -gt 0 ]; then
  echo "Not fetched (run again later; Wikimedia limits how often it serves files): ${FAILED[*]}" >&2
  exit 1
fi
