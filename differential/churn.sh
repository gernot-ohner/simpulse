#!/usr/bin/env bash
# Runs the long models of churn.blood in simpulse and in SimPy and compares their logs, twice: with the
# kernel as it is, and with a copy of it that keeps the records of signals and processes in pages of 2
# and not of 256, so that they are used again after a few rounds.
# Run from anywhere:  differential/churn.sh [FIRST_SEED [COUNT [ROUNDS]]]   (default: 1 40 3000)
# BLOOD and PYTHON choose the tools, as for run.sh, which runs this too. Exits 1 if a log differs.
set -euo pipefail
cd "$(dirname "$0")/.."

BLOOD=${BLOOD:-blood}
PYTHON=${PYTHON:-.venv/bin/python}
ARGS=("${1:-1}" "${2:-40}" "${3:-3000}")
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }
build() { "$BLOOD" build differential.churn.main -o "$1" >"$TMP/build" 2>&1 || { cat "$TMP/build" >&2; fail "the Blood program does not build"; }; }

"$PYTHON" -I differential/churn.py "${ARGS[@]}" > "$TMP/simpy" || fail "churn.py stopped with an error"

build "$TMP/churn"
mkdir "$TMP/copy"
cp package.blood package.lock "$TMP/copy"
cp -R src "$TMP/copy"
rm "$TMP/copy/src/"*_tests.blood
cp -R differential "$TMP/copy"
sed 's/^priv const PER_PAGE: u64 = 256$/priv const PER_PAGE: u64 = 2/' src/pages.blood > "$TMP/copy/src/pages.blood"
grep -q '^priv const PER_PAGE: u64 = 2$' "$TMP/copy/src/pages.blood" || fail "src/pages.blood has no line 'priv const PER_PAGE: u64 = 256'"
printf 'Workspace {\n    members: [".", "differential"]\n    toolchain: "0.0.30"\n}\n' > "$TMP/copy/workspace.blood"
(cd "$TMP/copy" && build "$TMP/churn_small")

differ=0
for kernel in churn churn_small; do
    "$TMP/$kernel" "${ARGS[@]}" > "$TMP/blood" || fail "the Blood program stopped with an error"
    cmp -s "$TMP/blood" "$TMP/simpy" && continue
    differ=$((differ + 1))
    echo "$kernel: first differences (< simpulse, > SimPy), in the model named in the next line"
    line=$(cmp "$TMP/blood" "$TMP/simpy" 2>&1 | sed 's/.*line //') || true
    head -n "$line" "$TMP/simpy" | grep '^model' | tail -1 || true
    diff "$TMP/blood" "$TMP/simpy" | head -10 || true
done
echo "long models=${ARGS[1]} rounds=${ARGS[2]} differ=$differ entries=$(wc -l < "$TMP/simpy" | tr -d ' ')"
[ "$differ" -eq 0 ]
