#!/bin/bash
# Build the VisionBoard release and install it as a Debian package, replacing
# the installed version. Pass --build-only to build the .deb without installing.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

BUILD_ONLY=false
case "${1:-}" in
    "") ;;
    --build-only) BUILD_ONLY=true ;;
    *)
        echo "Usage: $0 [--build-only]" >&2
        exit 2
        ;;
esac

if [ ! -x node_modules/.bin/tauri ]; then
    echo "Installing npm dependencies..."
    npm install
fi

PRODUCT=$(node -p "require('./src-tauri/tauri.conf.json').productName")
VERSION=$(node -p "require('./src-tauri/tauri.conf.json').version")
ARCH=$(dpkg --print-architecture)
DEB="src-tauri/target/release/bundle/deb/${PRODUCT}_${VERSION}_${ARCH}.deb"

STARTED=$(date +%s)
echo "Building ${PRODUCT} ${VERSION} release package..."
npx tauri build --bundles deb

# An earlier build leaves a package at the same path, so only accept one written by this build.
if [ ! -f "$DEB" ] || [ "$(stat -c %Y "$DEB")" -lt "$STARTED" ]; then
    echo "✗ Build finished without writing $DEB" >&2
    exit 1
fi
PACKAGE=$(dpkg-deb -f "$DEB" Package)
echo "✓ Built $DEB ($PACKAGE $VERSION)"

if [ "$BUILD_ONLY" = true ]; then
    exit 0
fi

echo "Installing $PACKAGE with sudo dpkg -i..."
sudo dpkg -i "$DEB"
# shellcheck disable=SC2016 # dpkg-query expands the ${Field} placeholders itself
echo "✓ Installed $(dpkg-query -W -f='${Package} ${Version}' "$PACKAGE") at $(command -v visionboard)"
