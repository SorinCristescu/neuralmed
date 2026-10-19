#!/bin/bash
# Builds NeuralMed-Agent-{version}.pkg and the self-update binary
# cnas-agent-darwin-universal (docs/cnas-agent-protocol.md §9.1, §9.5).
#
#   build-pkg.sh <version> <universal-binary> <output-dir>
#
# Signing is optional and driven by environment variables. Each step runs only
# when its variables are set; otherwise the output is unsigned.
#
#   APPLE_APP_IDENTITY        "Developer ID Application: … (TEAMID)" → codesign
#   APPLE_INSTALLER_IDENTITY  "Developer ID Installer: … (TEAMID)"   → productsign
#   APPLE_ID, APPLE_TEAM_ID, APPLE_APP_PASSWORD                      → notarize + staple
#                             (needs a signed .pkg)
#   APPLE_KEYCHAIN            keychain holding the identities (optional)
set -euo pipefail

if [[ $# -ne 3 ]]; then
  echo "usage: $0 <version> <universal-binary> <output-dir>" >&2
  exit 2
fi
VERSION=$1
BINARY=$2
OUT_DIR=$3

if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "error: version must be X.Y.Z, got '$VERSION'" >&2
  exit 2
fi
if [[ ! -f "$BINARY" ]]; then
  echo "error: binary not found: $BINARY" >&2
  exit 2
fi
if ! lipo "$BINARY" -verify_arch arm64 x86_64 2>/dev/null; then
  echo "error: $BINARY is not a universal (arm64 + x86_64) binary" >&2
  exit 2
fi

HERE=$(cd "$(dirname "$0")" && pwd)
LABEL="ro.neuralmed.agent"
APP_NAME="NeuralMed Agent.app"
PKG_NAME="NeuralMed-Agent-$VERSION.pkg"
UPDATE_NAME="cnas-agent-darwin-universal"

mkdir -p "$OUT_DIR"
OUT_DIR=$(cd "$OUT_DIR" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

keychain_args=()
if [[ -n "${APPLE_KEYCHAIN:-}" ]]; then
  keychain_args=(--keychain "$APPLE_KEYCHAIN")
fi

# ---- 1. App bundle -------------------------------------------------------
root="$work/root"
app="$root/Applications/$APP_NAME"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$BINARY" "$app/Contents/MacOS/cnas-agent"
chmod 755 "$app/Contents/MacOS/cnas-agent"
sed "s/@VERSION@/$VERSION/g" "$HERE/Info.plist.in" >"$app/Contents/Info.plist"
printf 'APPL????' >"$app/Contents/PkgInfo"
cp "$HERE/$LABEL.plist.in" "$app/Contents/Resources/$LABEL.plist.in"
plutil -lint "$app/Contents/Info.plist" "$app/Contents/Resources/$LABEL.plist.in" >/dev/null
find "$root" -type d -exec chmod 755 {} +
chmod 644 "$app/Contents/Info.plist" "$app/Contents/PkgInfo" "$app/Contents/Resources/$LABEL.plist.in"

# ---- 2. Code signature ---------------------------------------------------
if [[ -n "${APPLE_APP_IDENTITY:-}" ]]; then
  echo "==> codesign (Developer ID, hardened runtime)"
  codesign --force --timestamp --options runtime \
    --entitlements "$HERE/entitlements.plist" \
    --identifier "$LABEL" \
    ${keychain_args[@]+"${keychain_args[@]}"} --sign "$APPLE_APP_IDENTITY" "$app"
  codesign --verify --strict --verbose=2 "$app"
else
  echo "==> APPLE_APP_IDENTITY not set: ad-hoc signature only (unsigned build)"
  codesign --force --identifier "$LABEL" --sign - "$app"
fi

# The self-update binary, signed standalone with the same identity, hardened
# runtime, entitlements and timestamp as the bundle's executable. The agent
# swaps it into the installed bundle in place (§9.4); publish.mjs hashes and
# signs this exact file.
update="$OUT_DIR/$UPDATE_NAME"
cp "$BINARY" "$update"
chmod 755 "$update"
if [[ -n "${APPLE_APP_IDENTITY:-}" ]]; then
  codesign --force --timestamp --options runtime \
    --entitlements "$HERE/entitlements.plist" \
    --identifier "$LABEL" \
    ${keychain_args[@]+"${keychain_args[@]}"} --sign "$APPLE_APP_IDENTITY" "$update"
  codesign --verify --strict --verbose=2 "$update"
else
  codesign --force --identifier "$LABEL" --sign - "$update"
fi

# ---- 3. Component package ------------------------------------------------
pkgbuild --analyze --root "$root" "$work/component.plist" >/dev/null
# Never let Installer "relocate" the app to another copy it finds on disk.
i=0
while plutil -extract "$i" xml1 -o /dev/null "$work/component.plist" >/dev/null 2>&1; do
  plutil -replace "$i.BundleIsRelocatable" -bool NO "$work/component.plist"
  i=$((i + 1))
done
pkgbuild --root "$root" \
  --component-plist "$work/component.plist" \
  --identifier "$LABEL.pkg" \
  --version "$VERSION" \
  --install-location / \
  --scripts "$HERE/scripts" \
  "$work/agent.pkg"

# ---- 4. Product archive --------------------------------------------------
sed "s/@VERSION@/$VERSION/g" "$HERE/distribution.xml.in" >"$work/distribution.xml"
unsigned="$work/unsigned.pkg"
productbuild --distribution "$work/distribution.xml" \
  --package-path "$work" \
  "$unsigned"

pkg="$OUT_DIR/$PKG_NAME"
rm -f "$pkg"
if [[ -n "${APPLE_INSTALLER_IDENTITY:-}" ]]; then
  echo "==> productsign (Developer ID Installer)"
  productsign --timestamp ${keychain_args[@]+"${keychain_args[@]}"} --sign "$APPLE_INSTALLER_IDENTITY" "$unsigned" "$pkg"
  pkgutil --check-signature "$pkg"
else
  echo "==> APPLE_INSTALLER_IDENTITY not set: .pkg is unsigned"
  cp "$unsigned" "$pkg"
fi

# ---- 5. Notarization -----------------------------------------------------
if [[ -n "${APPLE_ID:-}" && -n "${APPLE_TEAM_ID:-}" && -n "${APPLE_APP_PASSWORD:-}" ]]; then
  if [[ -z "${APPLE_INSTALLER_IDENTITY:-}" || -z "${APPLE_APP_IDENTITY:-}" ]]; then
    echo "error: notarization needs a signed app and a signed .pkg (set APPLE_APP_IDENTITY and APPLE_INSTALLER_IDENTITY)" >&2
    exit 1
  fi
  echo "==> notarytool submit --wait"
  xcrun notarytool submit "$pkg" \
    --apple-id "$APPLE_ID" --team-id "$APPLE_TEAM_ID" --password "$APPLE_APP_PASSWORD" \
    --wait --timeout 30m --output-format json | tee "$work/notary.json"
  status=$(plutil -extract status raw "$work/notary.json" 2>/dev/null || echo unknown)
  if [[ "$status" != "Accepted" ]]; then
    id=$(plutil -extract id raw "$work/notary.json" 2>/dev/null || echo "")
    echo "error: notarization status '$status'" >&2
    if [[ -n "$id" ]]; then
      xcrun notarytool log "$id" \
        --apple-id "$APPLE_ID" --team-id "$APPLE_TEAM_ID" --password "$APPLE_APP_PASSWORD" >&2 || true
    fi
    exit 1
  fi
  xcrun stapler staple "$pkg"
  xcrun stapler validate "$pkg"
else
  echo "==> APPLE_ID / APPLE_TEAM_ID / APPLE_APP_PASSWORD not set: not notarized"
fi

echo "==> $pkg"
echo "==> $OUT_DIR/$UPDATE_NAME"
