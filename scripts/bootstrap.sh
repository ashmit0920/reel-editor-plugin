#!/bin/sh
# Reel Studio first step on macOS and Linux: make sure there is a Node to run the studio with.
# Uses a Node that is already installed (22.19 or newer); otherwise downloads the pinned
# official build from nodejs.org into ~/.reel-studio/runtime/node, checks its SHA-256 and
# unpacks it there. No admin rights, no installer, nothing outside ~/.reel-studio.
# Prints one JSON line: {"ok":true,"node":"<path>","version":"x.y.z","installed":true|false}
# or {"ok":false,"error":"<plain sentence>","code":"..."}.
#
#   sh scripts/bootstrap.sh            check, and download only if needed
#   sh scripts/bootstrap.sh --check    check only, never download
#
# The pins below must match config/runtime.json (a test keeps them in step).
set -u

NODE_VERSION="24.24.0"
NODE_MIN="22.19.0"
PIN_darwin_arm64="a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14"
PIN_darwin_x64="584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272"
PIN_linux_x64="dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937"
PIN_linux_arm64="b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8"

RUNTIME="${REEL_STUDIO_RUNTIME:-$HOME/.reel-studio/runtime}"
MODE="${1:-}"

fail() {
  printf '{"ok":false,"error":"%s","code":"%s"}\n' "$1" "$2"
  exit 1
}

ok() {
  printf '{"ok":true,"node":"%s","version":"%s","installed":%s}\n' "$1" "$2" "$3"
  exit 0
}

# 0 when version $1 >= version $2 (x.y.z)
at_least() {
  a1=$(echo "$1" | cut -d. -f1); a2=$(echo "$1" | cut -d. -f2); a3=$(echo "$1" | cut -d. -f3)
  b1=$(echo "$2" | cut -d. -f1); b2=$(echo "$2" | cut -d. -f2); b3=$(echo "$2" | cut -d. -f3)
  [ "${a1:-0}" -gt "${b1:-0}" ] && return 0; [ "${a1:-0}" -lt "${b1:-0}" ] && return 1
  [ "${a2:-0}" -gt "${b2:-0}" ] && return 0; [ "${a2:-0}" -lt "${b2:-0}" ] && return 1
  [ "${a3:-0}" -ge "${b3:-0}" ]
}

# Prints the version of the Node at $1 if it starts and is new enough.
usable() {
  [ -x "$1" ] || return 1
  v=$("$1" --version 2>/dev/null | sed 's/^v//') || return 1
  case "$v" in [0-9]*.[0-9]*.[0-9]*) ;; *) return 1 ;; esac
  at_least "$v" "$NODE_MIN" || return 1
  echo "$v"
}

# 1. Our own Node, from an earlier run.
OWN="$RUNTIME/node/bin/node"
if v=$(usable "$OWN"); then ok "$OWN" "$v" false; fi

# 2. A Node already on this computer (unless told to ignore it, for testing).
if [ -z "${REEL_STUDIO_IGNORE_SYSTEM_NODE:-}" ]; then
  SYS=$(command -v node 2>/dev/null || true)
  if [ -n "$SYS" ] && v=$(usable "$SYS"); then ok "$SYS" "$v" false; fi
fi

[ "$MODE" = "--check" ] && fail "Reel Studio needs a helper program that isn't installed yet." "no_node"

# 3. Download the pinned build.
case "$(uname -s)" in
  Darwin) OS=darwin ;;
  Linux) OS=linux ;;
  *) fail "This kind of computer isn't supported yet; the setup guide has other options." "unsupported_platform" ;;
esac
case "$(uname -m)" in
  arm64|aarch64) ARCH=arm64 ;;
  x86_64|amd64) ARCH=x64 ;;
  *) fail "This kind of computer isn't supported yet; the setup guide has other options." "unsupported_platform" ;;
esac
# An Intel shell on an Apple silicon Mac (Rosetta) still gets the native build.
if [ "$OS" = darwin ] && [ "$ARCH" = x64 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = 1 ]; then ARCH=arm64; fi

NAME="node-v$NODE_VERSION-$OS-$ARCH"
URL="https://nodejs.org/dist/v$NODE_VERSION/$NAME.tar.gz"
eval "SUM=\${PIN_${OS}_${ARCH}}"
# Tests swap in a stand-in archive; both the address and its checksum must be given.
if [ -n "${REEL_STUDIO_NODE_URL:-}" ] && [ -n "${REEL_STUDIO_NODE_SHA256:-}" ]; then
  URL="$REEL_STUDIO_NODE_URL"; SUM="$REEL_STUDIO_NODE_SHA256"; NAME="${REEL_STUDIO_NODE_DIR:-$NAME}"
fi

mkdir -p "$RUNTIME" || fail "I couldn't make a folder in your home folder, so check there is free space." "no_space"
TMP="$RUNTIME/.node-staging"
rm -rf "$TMP"
mkdir -p "$TMP"
ARCHIVE="$TMP/node.tar.gz"

if ! curl -fsSL --retry 3 --connect-timeout 20 -o "$ARCHIVE" "$URL" 2>/dev/null; then
  rm -rf "$TMP"
  fail "I couldn't download a helper program, so check your internet connection and try again." "download_failed"
fi

if command -v shasum >/dev/null 2>&1; then GOT=$(shasum -a 256 "$ARCHIVE" | cut -d' ' -f1)
else GOT=$(sha256sum "$ARCHIVE" | cut -d' ' -f1); fi
if [ "$GOT" != "$SUM" ]; then
  rm -rf "$TMP"
  fail "A download didn't match what I expected, so I stopped to keep your computer safe; try again later." "checksum_mismatch"
fi

if ! tar -xzf "$ARCHIVE" -C "$TMP" 2>/dev/null || [ ! -x "$TMP/$NAME/bin/node" ]; then
  rm -rf "$TMP"
  fail "A download came through damaged, so try again." "bad_archive"
fi

rm -rf "$RUNTIME/node"
mv "$TMP/$NAME" "$RUNTIME/node"
rm -rf "$TMP"

if v=$(usable "$OWN"); then ok "$OWN" "$v" true; fi
fail "The helper program downloaded but won't start on this computer; the setup guide has other options." "node_broken"
