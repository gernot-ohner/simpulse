#!/usr/bin/env bash
# Runs the same random models in simpulse and in SimPy and compares their logs line by line.
# Run from anywhere:  differential/run.sh [FIRST_SEED [COUNT]]   (default: 1 5000)
# BLOOD and PYTHON choose the tools (defaults: blood, .venv/bin/python).
# Then runs the long models (churn.sh) and those about conditions in conditions (trees.sh).
# Exits 1 if a model differs, and shows the one with the shortest SimPy log.
set -euo pipefail
cd "$(dirname "$0")/.."

BLOOD=${BLOOD:-blood}
PYTHON=${PYTHON:-.venv/bin/python}
FIRST=${1:-1}
COUNT=${2:-5000}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }

command -v "$PYTHON" >/dev/null || fail "no SimPy environment at $PYTHON; see docs/maintaining.md"
[ "$COUNT" -gt 0 ] || fail "COUNT must be at least 1"

"$BLOOD" build differential.main -o "$TMP/differential" >"$TMP/build" 2>&1 || { cat "$TMP/build" >&2; fail "the Blood program does not build"; }
"$TMP/differential" "$FIRST" "$COUNT" > "$TMP/blood" || fail "the Blood program stopped with an error"
"$PYTHON" -I differential/model.py "$FIRST" "$COUNT" > "$TMP/simpy" || fail "model.py stopped with an error"

for side in blood simpy; do
    lines=$(wc -l < "$TMP/$side")
    [ "$lines" -eq "$COUNT" ] || fail "$side printed $lines models, expected $COUNT"
done

# Prints the number of models that differ, the seed of the smallest one (- if there is none)
# and the number of log entries on the SimPy side.
read -r differ seed entries < <(awk '
    NR == FNR { blood[FNR] = $0; next }
    { entries += NF - 1 }
    blood[FNR] != $0 { differ++; if (seed == "" || NF < size) { seed = $1; size = NF } }
    END { print differ + 0, (seed == "" ? "-" : seed), entries + 0 }
' "$TMP/blood" "$TMP/simpy")

echo "models=$COUNT differ=$differ entries=$entries"
if [ "$differ" -eq 0 ]; then
    differential/churn.sh
    differential/trees.sh
    exit
fi

echo "smallest model that differs: seed $seed"
"$PYTHON" -I differential/model.py show "$seed"
echo "blood: $(grep "^$seed " "$TMP/blood" || echo "$seed (empty log)")"
echo "simpy: $(grep "^$seed " "$TMP/simpy" || echo "$seed (empty log)")"
exit 1
