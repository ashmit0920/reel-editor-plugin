#!/usr/bin/env bash
# Reel Studio tests: unit tests (fast, no engine needed beyond FFmpeg), then word timing, the
# end-to-end run over tests/clips/ and the flow walk (need the engine; minutes per clip).
#   tests/run.sh          unit + end-to-end, every clip in every look (several hours)
#   tests/run.sh unit     unit only
#   LOOKS="mono" tests/run.sh   end-to-end in the looks named only
set -euo pipefail
cd "$(dirname "$0")/.."
node --test "tests/unit/*.test.mjs"
[ "${1:-}" = "unit" ] && exit 0
# Transcript timing against spoken words with known times (clean, then with room noise).
node tests/e2e/timing.mjs
node tests/e2e/timing.mjs --noise --voice kal
if ! ls tests/clips/*.{mp4,mov,m4v,webm,mkv} >/dev/null 2>&1; then
  bash tests/clips/fetch.sh
fi
# Every clip, unattended, against the acceptance criteria; then the in-chat flow and every
# change offered after the video exists, on the short clip.
status=0
for look in ${LOOKS:-linen sticker mono marquee}; do
  node tests/e2e/run.mjs --look "$look" || status=1
done
node tests/e2e/flow.mjs || status=1
# v1.1: effects fit the room they ask for; ten short clips through one batch.
node tests/e2e/effect-sizes.cjs || status=1
node tests/e2e/batch.mjs || status=1
exit $status
