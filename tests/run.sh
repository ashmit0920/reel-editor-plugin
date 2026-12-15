#!/usr/bin/env bash
# Reel Studio tests: unit tests (fast, no engine needed beyond FFmpeg), then the end-to-end run
# over tests/clips/ (needs the engine installed; minutes per clip).
#   tests/run.sh          unit + end-to-end
#   tests/run.sh unit     unit only
set -euo pipefail
cd "$(dirname "$0")/.."
node --test "tests/unit/*.test.mjs"
[ "${1:-}" = "unit" ] && exit 0
if ! ls tests/clips/*.{mp4,mov,m4v,webm,mkv} >/dev/null 2>&1; then
  bash tests/clips/fetch.sh
fi
node tests/e2e/run.mjs
