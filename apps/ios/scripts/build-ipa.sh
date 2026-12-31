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

# Standalone mode serves the web app from inside the IPA via the on-device loopback server.
WEB_DIST="$ROOT_DIR/apps/web/dist"
if [ "${SKIP_WEB_BUILD:-0}" != "1" ]; then
  echo "[AuraMix iOS] Building web app for standalone bundle"
  (cd "$ROOT_DIR" && npm run build --workspace=@auramix/shared && npm run build --workspace=@auramix/web)
fi
if [ ! -f "$WEB_DIST/index.html" ]; then
  echo "[AuraMix iOS] Web bundle missing at $WEB_DIST/index.html — run npm run build --workspace=@auramix/web" >&2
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

rm -rf "$APP_PATH/WebDist"
cp -R "$WEB_DIST" "$APP_PATH/WebDist"
if [ ! -f "$APP_PATH/WebDist/index.html" ]; then
  echo "[AuraMix iOS] Failed to embed WebDist into $APP_PATH" >&2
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
