#!/usr/bin/env sh
# Rebuild index.html from the source parts in src/ (live.js runs after app.js, before story.js boots the page).
set -e
cd "$(dirname "$0")"
{ printf '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n'; cat src/1-head.html src/2-body.html src/3-app.js src/3-live.js src/4-story.js; } > index.html
