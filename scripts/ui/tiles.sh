#!/usr/bin/env bash
# Split full-page screenshots into readable tiles. Usage: scripts/ui/tiles.sh <round> page@width...
set -euo pipefail
dir="$(dirname "$0")/../../.ui-shots/$1"; shift
for name in "$@"; do
  src="$dir/$name.png"
  w=$(sips -g pixelWidth "$src" | awk '/pixelWidth/{print $2}')
  h=$(sips -g pixelHeight "$src" | awk '/pixelHeight/{print $2}')
  step=$(( w * 62 / 100 )); i=0; top=0
  while [ "$top" -lt "$h" ]; do
    th=$(( h - top < step ? h - top : step ))
    sips -c "$th" "$w" --cropOffset "$top" 0 "$src" --out "$dir/${name}__$i.png" >/dev/null
    top=$(( top + step )); i=$(( i + 1 ))
  done
  echo "$name ${w}x${h} -> $i tiles"
done
