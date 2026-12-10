#!/usr/bin/env bash
# Download the 18 brand images (logos, slide divider photos, favicon) from the
# old Lovable-hosted app into public/brand/. They were never in the code export.
#
# Usage (Cloud Shell or any machine with curl):
#   ./scripts/fetch-brand-assets.sh https://your-old-app.lovable.app
#
# If a file fails, open <old-app-url>/__l5e/assets-v1/... in a browser while the
# old app still exists, save it into public/brand/ with the listed file name.
set -euo pipefail
BASE="${1:?usage: fetch-brand-assets.sh <old app URL, e.g. https://xxx.lovable.app>}"
BASE="${BASE%/}"
DIR="$(cd "$(dirname "$0")/.." && pwd)/public/brand"
mkdir -p "$DIR"
ok=0; fail=0
while read -r path name; do
  [[ -z "$path" ]] && continue
  if curl -fsSL "$BASE$path" -o "$DIR/$name"; then
    echo "ok    $name"; ok=$((ok+1))
  else
    echo "FAIL  $name  ($BASE$path)"; fail=$((fail+1)); rm -f "$DIR/$name"
  fi
done < "$(dirname "$0")/brand-assets.txt"
echo "$ok downloaded, $fail failed -> $DIR"
