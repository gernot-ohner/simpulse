#!/usr/bin/env bash
# Runs a port and its SimPy original on the same random draws and compares what they print.
# Called by examples/NAME/compare.sh as: compare.sh NAME "SIZES" [FIRST_SEED [COUNT]]
# For each seed and each size the original runs first and records its draws; the port reads
# them. A size is the last argument of both programs, for example the number of customers; the
# word "seed" in it stands for the seed. The published seed, 42, is not among the default ones.
# BLOOD and PYTHON choose the tools (defaults: blood, .venv/bin/python), LIMIT the seconds
# that one run of either side may take (default 20). Exits 1 if a run differs.
set -euo pipefail
cd "$(dirname "$0")/../.."

NAME=$1
SIZES=$2
FIRST=${3:-1001}
COUNT=${4:-200}
BLOOD=${BLOOD:-blood}
PYTHON=${PYTHON:-.venv/bin/python}
LIMIT=${LIMIT:-20}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }
limited() { perl -e 'alarm shift; exec @ARGV or die "cannot run $ARGV[0]\n"' "$LIMIT" "$@"; }

command -v "$PYTHON" >/dev/null || fail "no SimPy environment at $PYTHON; see docs/maintaining.md"
[ "$COUNT" -gt 0 ] || fail "COUNT must be at least 1"
"$BLOOD" build "$NAME.main" -o "$TMP/port" >"$TMP/build" 2>&1 || { cat "$TMP/build" >&2; fail "the port does not build"; }

differ=0
lines=0
for ((seed = FIRST; seed < FIRST + COUNT; seed++)); do
    same=1
    for size in ${SIZES//seed/$seed}; do
        : > "$TMP/tape"
        limited "$PYTHON" -I "examples/$NAME/original.py" "$seed" "$TMP/tape" "$size" > "$TMP/simpy" 2> "$TMP/errors" ||
            { tail -n 3 "$TMP/errors" >&2; fail "original.py stopped with an error (seed $seed, size $size)"; }
        # A port that stops with an error differs too.
        limited "$TMP/port" "$TMP/tape" "$size" > "$TMP/blood" 2>&1 || echo "(exit status $?)" >> "$TMP/blood"
        lines=$((lines + $(wc -l < "$TMP/simpy")))
        cmp -s "$TMP/simpy" "$TMP/blood" && continue
        [ "$same$differ" = 10 ] && { echo "first difference, seed $seed, size $size (< SimPy, > simpulse):"; diff "$TMP/simpy" "$TMP/blood" | head -n 20 || true; }
        same=0
    done
    [ "$same" = 1 ] || differ=$((differ + 1))
done
echo "$NAME: seeds=$COUNT differ=$differ sizes=\"$SIZES\" lines=$lines"
[ "$differ" -eq 0 ]
