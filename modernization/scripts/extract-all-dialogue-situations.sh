#!/usr/bin/env bash
# extract-all-dialogue-situations.sh
# Runs extract-character-dialogue.ts for every character with a
# *.native-dialogue.json file (excluding shared-* assets).
# Outputs to modernization/out/dialogue-situations/
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT_DIR="$ROOT/modernization/out/dialogue-situations"
SCRIPT="$ROOT/modernization/scripts/extract-character-dialogue.ts"

mkdir -p "$OUT_DIR"

# List all native-dialogue.json files, strip the suffix, exclude shared-*
CHARAS=$(ls "$ROOT/modernization/out/"*.native-dialogue.json \
  | sed 's|.*/||' \
  | sed 's|\.native-dialogue\.json$||' \
  | grep -v '^shared-' \
  | sort)

TOTAL=$(echo "$CHARAS" | wc -l)
echo "==> Found $TOTAL character(s) with native-dialogue.json"
echo "==> Output: $OUT_DIR"
echo ""

COUNT=0
for CHARA in $CHARAS; do
  COUNT=$((COUNT + 1))
  printf "[%2d/%2d] %-35s " "$COUNT" "$TOTAL" "$CHARA"
  IN="$ROOT/modernization/out/${CHARA}.native-dialogue.json"
  if npx tsx "$SCRIPT" "$CHARA" > /dev/null 2>&1; then
    # The script writes to modernization/out/<chara>.dialogue-situations.json
    SRC="$ROOT/modernization/out/${CHARA}.dialogue-situations.json"
    mv "$SRC" "$OUT_DIR/"
    SITUATIONS=$(node -e "console.log(require('$OUT_DIR/${CHARA}.dialogue-situations.json').length)" 2>/dev/null || echo "?")
    echo "OK ($SITUATIONS situations)"
  else
    echo "FAILED"
  fi
done

echo ""
echo "==> Done. $TOTAL characters extracted to $OUT_DIR"
ls -lh "$OUT_DIR"/
