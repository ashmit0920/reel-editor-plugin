#!/usr/bin/env bash
# Download a story's source photos (not committed). Usage: ./fetch_photos.sh stories/until-four
set -euo pipefail
dir="${1:?story folder}"; mkdir -p "$dir/photos"
src=$(jq -r .source "$dir/story.json")
for p in $(jq -r '.frames[].photo' "$dir/story.json"); do
  out="$dir/photos/$p.jpg"
  [ -s "$out" ] || { curl -fsSL -o "$out.part" "${src/\{photo\}/$p}" && mv "$out.part" "$out"; }
done
