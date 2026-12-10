#!/bin/sh
set -eu

case ${1:-} in
  type|manage|use|connect) feature=$1 ;;
  *) echo 'Usage: sh video/render-feature-demo.sh type|manage|use|connect' >&2; exit 2 ;;
esac

root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
stage=$(mktemp -d "${TMPDIR:-/tmp}/kata-feature-$feature.XXXXXX")
trap 'rm -rf -- "$stage"' EXIT INT TERM

mkdir -p "$stage/explainer/assets/fonts"
sed 's|"\.\./|"./|g' "$root/video/$feature/index.html" > "$stage/index.html"
cp "$root/video/feature-demo.css" "$root/video/feature-demo.js" "$stage/"
cp "$root/video/explainer/assets/gsap.min.js" "$stage/explainer/assets/"
cp "$root/video/explainer/assets/fonts/PretendardVariable.woff2" "$stage/explainer/assets/fonts/"

if [ -n "${HYPERFRAMES_BIN:-}" ]; then
  set -- "$HYPERFRAMES_BIN"
else
  set -- npx --yes hyperframes@0.10.30
fi
"$@" lint "$stage"
"$@" render "$stage" --fps 30 --workers 2 --quality looks \
  --output "$root/homepage/src/assets/kata-$feature.mp4"
