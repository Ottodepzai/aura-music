#!/usr/bin/env bash
set -euo pipefail

# Builds an unsigned iOS .ipa for sideloading (Sideloadly / AltStore / Apple Configurator).
# Must run on macOS with Xcode installed and xcodegen on PATH.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
IOS_DIR="$ROOT_DIR/apps/ios"
VERSION="${1:-}"
if [ -z "$VERSION" ]; then
  VERSION="$(node -p "require('$ROOT_DIR/package.json').version")"
fi
VERSION="${VERSION#v}"
BUILD_NUMBER="${2:-$(printf '%s' "$VERSION" | awk -F. '{ printf "%d%02d%02d", $1, $2, $3 }')}"
OUT_DIR="${OUTPUT_DIR:-$IOS_DIR/build}"
IPA_NAME="AuraMix-iOS-${VERSION}.ipa"

if ! command -v xcodegen >/dev/null 2>&1; then
  echo "[AuraMix iOS] xcodegen is required (brew install xcodegen)" >&2
  exit 1
fi

echo "[AuraMix iOS] Building unsigned IPA v${VERSION} (build ${BUILD_NUMBER})"
plutil -lint "$IOS_DIR/AuraMix/Info.plist"

cd "$IOS_DIR"
xcodegen generate --spec project.yml

DERIVED="$OUT_DIR/DerivedData"
rm -rf "$DERIVED"
mkdir -p "$OUT_DIR"
rm -f "$OUT_DIR/$IPA_NAME"

xcodebuild \
  -project "$IOS_DIR/AuraMix.xcodeproj" \
  -scheme AuraMix \
  -configuration Release \
  -sdk iphoneos \
  -destination "generic/platform=iOS" \
  -derivedDataPath "$DERIVED" \
  MARKETING_VERSION="$VERSION" \
  CURRENT_PROJECT_VERSION="$BUILD_NUMBER" \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  DEVELOPMENT_TEAM="" \
  build

APP_PATH="$DERIVED/Build/Products/Release-iphoneos/AuraMix.app"
if [ ! -d "$APP_PATH" ]; then
  echo "[AuraMix iOS] Build finished without $APP_PATH" >&2
  exit 1
fi

STAGE="$OUT_DIR/stage"
rm -rf "$STAGE"
mkdir -p "$STAGE/Payload"
cp -R "$APP_PATH" "$STAGE/Payload/AuraMix.app"
(cd "$STAGE" && COPYFILE_DISABLE=1 zip -qry "$OUT_DIR/$IPA_NAME" Payload)
rm -rf "$STAGE"

echo "[AuraMix iOS] Packaged $OUT_DIR/$IPA_NAME"
ls -lh "$OUT_DIR/$IPA_NAME"
