#!/usr/bin/env bash
# Runs the random models of trees/trees.blood, which are about conditions inside conditions, in simpulse
# and in SimPy and compares their logs line by line, once for each sum of flags. trees/trees.blood says
# what the flags mean. The default has 6, where SimPy is used as it is, and 30, where simpulse also
# cancels what SimPy cannot, and trees.py does the same to SimPy by hand.
# Run from anywhere:  differential/trees.sh [FIRST_SEED [COUNT [FLAGS...]]]   (default: 1 5000 6 30)
# BLOOD and PYTHON choose the tools, as for run.sh, which runs this too. Exits 1 if a model differs, and
# names the first ones. `python -I differential/trees.py show SEED FLAGS` tells what happens in one.
set -euo pipefail
cd "$(dirname "$0")/.."

BLOOD=${BLOOD:-blood}
PYTHON=${PYTHON:-.venv/bin/python}
FIRST=${1:-1}
COUNT=${2:-5000}
if [ $# -gt 2 ]; then FLAGS=("${@:3}"); else FLAGS=(6 30); fi
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }

[ "$COUNT" -gt 0 ] || fail "COUNT must be at least 1"
"$BLOOD" build differential.trees.main -o "$TMP/trees" >"$TMP/build" 2>&1 || { cat "$TMP/build" >&2; fail "the Blood program does not build"; }

failed=0
for flags in "${FLAGS[@]}"; do
    "$TMP/trees" "$FIRST" "$COUNT" "$flags" > "$TMP/blood" || fail "the Blood program stopped with an error"
    "$PYTHON" -I differential/trees.py "$FIRST" "$COUNT" "$flags" > "$TMP/simpy" || fail "trees.py stopped with an error"
    for side in blood simpy; do
        lines=$(wc -l < "$TMP/$side")
        [ "$lines" -eq "$COUNT" ] || fail "$side printed $lines models, expected $COUNT"
    done
    read -r differ seeds < <(awk '
        NR == FNR { blood[FNR] = $0; next }
        blood[FNR] != $0 { if (++differ <= 10) seeds = seeds " " $1 }
        END { print differ + 0, seeds }
    ' "$TMP/blood" "$TMP/simpy")
    echo "condition trees=$COUNT flags=$flags differ=$differ${seeds:+ first seeds: $seeds}"
    [ "$differ" -eq 0 ] || failed=1
done
[ "$failed" -eq 0 ]
