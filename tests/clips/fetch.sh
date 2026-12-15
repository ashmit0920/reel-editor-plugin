#!/usr/bin/env bash
# Download the test clips (none are committed). Licences and credits: tests/clips/README.md.
set -euo pipefail
cd "$(dirname "$0")"
UA="ReelStudioTests/0.1 (test footage fetch)"
get() { # name url
  if [ -s "$1" ]; then echo "have $1"; return; fi
  echo "fetching $1"
  for i in 1 2 3 4; do
    if curl -fsSL -A "$UA" -o "$1.part" "$2"; then mv "$1.part" "$1"; return; fi
    sleep $((i * 5))
  done
  rm -f "$1.part"; echo "could not fetch $1" >&2; return 1
}
# 1. Landscape interview, plain wall, one speaker, 84 s (reframing, a retake, fillers, burned-in title and outro).
get wikipedians-speak-gautam-john.webm "https://upload.wikimedia.org/wikipedia/commons/transcoded/5/55/WikipediansSpeak-Gautam_John.webm/WikipediansSpeak-Gautam_John.webm.720p.vp9.webm"
