#!/bin/bash
# Builds MuPDF as a static library for this Mac's processor, once. The version and
# the switches match the mupdf.js package that packages/pdf-mupdf uses, so both
# engines read a page the same way. MuPDF is under the AGPL: see docs/system/open-decisions.md.
set -euo pipefail
cd "$(dirname "$0")/.."

version=1.28.6
checksum=dc85000640a45d90ca9b77b061f6ca67cce0c4d4fbecf8819647baf573eef101
target=modules/pdf-engine/vendor
[ "$(cat "$target/version" 2>/dev/null)" = "$version" ] && exit 0

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
echo "Downloading and building MuPDF $version (about 70 MB, once)"
curl -fsSL -o "$work/source.tar.gz" "https://github.com/ArtifexSoftware/mupdf-downloads/releases/download/$version/mupdf-$version-source.tar.gz"
echo "$checksum  $work/source.tar.gz" | shasum -a 256 -c - >/dev/null
tar xzf "$work/source.tar.gz" -C "$work"
make -C "$work/mupdf-$version-source" -j "$(sysctl -n hw.ncpu)" build=release OUT=build/out \
  XCFLAGS="-mmacosx-version-min=14.0 -DTOFU -DTOFU_CJK_EXT -DFZ_ENABLE_HYPHEN=0" \
  brotli=no mujs=no extract=no xps=no svg=no libs > "$work/log" 2>&1 || { tail -30 "$work/log"; exit 1; }

rm -rf "$target"
mkdir -p "$target"
cp "$work/mupdf-$version-source"/build/out/libmupdf*.a "$target/"
cp -R "$work/mupdf-$version-source/include" "$target/include"
echo "$version" > "$target/version"
