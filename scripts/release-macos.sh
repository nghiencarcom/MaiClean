#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

VERSION="$(node -p "require('./package.json').version")"
SIGN_ID="${CLEAN_SIGN_IDENTITY:-0444D0DDC96ED797D3B5062F5D2B84834E70B4CF}"
APP_BUILT="$ROOT_DIR/target/universal-apple-darwin/release/bundle/macos/Mai Clean.app"
RELEASES_DIR="$ROOT_DIR/releases"
DMG_PATH="$RELEASES_DIR/Mai_Clean_${VERSION}_universal.dmg"
TAR_PATH="$RELEASES_DIR/MaiClean_${VERSION}_universal.app.tar.gz"

echo "==> Removing previous target artifacts and old release DMGs..."
cargo clean
rm -rf "$RELEASES_DIR"/Clean.app "$RELEASES_DIR"/"Mai Clean.app" "$RELEASES_DIR"/Clean_*.dmg "$RELEASES_DIR"/Mai_Clean_*.dmg "$RELEASES_DIR"/MaiClean_*.app.tar.gz

echo "==> Building Mai Clean v${VERSION} (universal-apple-darwin)..."
npm run tauri build -- --target universal-apple-darwin --bundles app

if [[ -n "$SIGN_ID" ]]; then
  echo "==> Signing Mai Clean.app with identity $SIGN_ID..."
  codesign --force --deep --options runtime --timestamp=none --sign "$SIGN_ID" "$APP_BUILT"
  codesign --verify --deep --strict "$APP_BUILT"
fi

mkdir -p "$RELEASES_DIR"
rm -rf "$RELEASES_DIR/Mai Clean.app"
cp -R "$APP_BUILT" "$RELEASES_DIR/Mai Clean.app"

echo "==> Packaging $TAR_PATH for auto-updater..."
COPYFILE_DISABLE=1 tar -czf "$TAR_PATH" -C "$RELEASES_DIR" "Mai Clean.app"

echo "==> Packaging $DMG_PATH..."
hdiutil create -volname "Mai Clean ${VERSION}" -srcfolder "$RELEASES_DIR/Mai Clean.app" -ov -format UDZO "$DMG_PATH"

echo "==> Cleaning intermediate Rust target files to keep workspace small..."
cargo clean

echo "Done! Released: $DMG_PATH and $TAR_PATH"
