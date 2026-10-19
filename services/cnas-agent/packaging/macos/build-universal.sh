#!/bin/bash
# Builds the universal (arm64 + amd64, cgo) macOS agent binary.
#
#   build-universal.sh <version> <default-app-url> <output-binary>
#
# Must run on macOS with Xcode command-line tools (clang, lipo).
# Build-time values follow docs/cnas-agent-protocol.md §9.6.
set -euo pipefail

if [[ $# -ne 3 ]]; then
  echo "usage: $0 <version> <default-app-url> <output-binary>" >&2
  exit 2
fi
VERSION=$1
DEFAULT_APP=$2
OUT=$3

if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "error: version must be X.Y.Z, got '$VERSION'" >&2
  exit 2
fi
if [[ ! "$DEFAULT_APP" =~ ^https:// ]]; then
  echo "error: default app must be an https:// URL, got '$DEFAULT_APP'" >&2
  exit 2
fi

AGENT_DIR=$(cd "$(dirname "$0")/../.." && pwd)
mkdir -p "$(dirname "$OUT")"
OUT=$(cd "$(dirname "$OUT")" && pwd)/$(basename "$OUT")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

LDFLAGS="-s -w -X main.version=$VERSION -X github.com/neuralmed/cnas-agent/internal/config.DefaultApp=$DEFAULT_APP"
export CGO_ENABLED=1 GOOS=darwin MACOSX_DEPLOYMENT_TARGET=13.0

for arch in arm64 amd64; do
  echo "==> go build darwin/$arch"
  (cd "$AGENT_DIR" && GOARCH=$arch go build -trimpath -ldflags "$LDFLAGS" \
    -o "$work/cnas-agent-$arch" ./cmd/cnas-agent)
done

lipo -create -output "$OUT" "$work/cnas-agent-arm64" "$work/cnas-agent-amd64"
chmod 755 "$OUT"
lipo -info "$OUT"

# The -X flags are silently ignored when the variable does not exist, so
# check that both values actually landed in the binary.
got=$("$OUT" version 2>/dev/null | head -n1 || true)
if [[ "$got" != "$VERSION" ]]; then
  echo "error: '$OUT version' printed '$got', expected '$VERSION' (is main.version the variable the agent prints?)" >&2
  exit 1
fi
if ! grep -aqF "$DEFAULT_APP" "$OUT"; then
  echo "error: DefaultApp '$DEFAULT_APP' is not in the binary (does internal/config.DefaultApp exist?)" >&2
  exit 1
fi
echo "==> $OUT ($VERSION, $DEFAULT_APP)"
