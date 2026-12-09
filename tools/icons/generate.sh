#!/usr/bin/env sh
# Regenerates the PWA icons in apps/web/public/icons from the SVGs here (needs ImageMagick 7).
set -eu
here=$(dirname "$0")
out="$here/../../apps/web/public/icons"
mkdir -p "$out"
png() { magick -background none -density 384 "$here/$1" -resize "$2x$2" "PNG32:$out/$3"; }
png icon.svg 192 icon-192.png
png icon.svg 512 icon-512.png
png icon.svg 180 apple-touch-icon.png
png maskable.svg 512 maskable-512.png
png badge.svg 72 badge-72.png
