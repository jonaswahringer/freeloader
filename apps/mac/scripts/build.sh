#!/bin/bash
# Builds "out/Freeloader Test.app" for Apple silicon, signed for this Mac only.
# Add --clean to remove everything that was only needed to build it, about 3 GB.
set -euo pipefail
cd "$(dirname "$0")/.."
export LANG=en_US.UTF-8 # CocoaPods needs it

scripts/build-mupdf.sh
if [ macos/Podfile -nt macos/Pods/Manifest.lock ] || ! cmp -s macos/Podfile.lock macos/Pods/Manifest.lock; then (cd macos && pod install); fi
echo "Building. The first time takes a few minutes."
xcodebuild -workspace macos/FreeloaderTest.xcworkspace -scheme FreeloaderTest -configuration Release \
  -derivedDataPath macos/build ARCHS=arm64 ONLY_ACTIVE_ARCH=YES COMPILER_INDEX_STORE_ENABLE=NO build > macos/build.log 2>&1 ||
  { grep -E "error:" macos/build.log | sort -u | head -20; echo "Failed. Everything is in apps/mac/macos/build.log"; exit 1; }

rm -rf out
mkdir out
cp -R "macos/build/Build/Products/Release/Freeloader Test.app" out/
[ "${1:-}" = "--clean" ] && rm -rf macos/build macos/Pods macos/build.log modules/pdf-engine/vendor
du -sh "out/Freeloader Test.app"
