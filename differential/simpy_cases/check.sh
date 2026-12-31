#!/usr/bin/env bash
# Runs every case and compares its log with expected/, which records the behaviour of SimPy 4.1.2.
# Run from anywhere:  differential/simpy_cases/check.sh [write]
# `write` records the present output as the expected one; read the diff before committing it.
# PYTHON chooses the interpreter (default: .venv/bin/python in the repository root).
# Exits 1 if a case differs, and shows the difference (- expected, + actual).
set -euo pipefail
cd "$(dirname "$0")/../.."

CASES=differential/simpy_cases
export PYTHON=${PYTHON:-.venv/bin/python}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
export TMP

fail() { echo "FAIL: $*" >&2; exit 1; }

command -v "$PYTHON" >/dev/null || fail "no interpreter at $PYTHON; see docs/maintaining.md"
version=$("$PYTHON" -I -c 'from importlib.metadata import version; print(version("simpy"))') || fail "$PYTHON has no SimPy"
[ "$version" = 4.1.2 ] || fail "the cases record SimPy 4.1.2, but $PYTHON has $version"

# A case that stops with an error leaves its traceback in the log and so differs.
# shellcheck disable=SC2016
printf '%s\n' "$CASES"/[0-9]*.py | xargs -P 8 -I{} sh -c '
    out="$TMP/$(basename "$1" .py).txt"
    "$PYTHON" -I "$1" > "$out" 2>&1 || echo "exit status $?" >> "$out"
' sh {}

cases=$(find "$TMP" -name '*.txt' | wc -l | tr -d ' ')
[ "$cases" -gt 0 ] || fail "no cases found"

if [ "${1:-}" = write ]; then
    mkdir -p "$CASES/expected"
    rm -f "$CASES"/expected/*.txt
    cp "$TMP"/*.txt "$CASES/expected/"
fi

differ=0
for name in $(ls "$TMP" "$CASES/expected" | grep '\.txt$' | sort -u); do
    diff -uN "$CASES/expected/$name" "$TMP/$name" || differ=$((differ + 1))
done
echo "cases=$cases differ=$differ"
[ "$differ" -eq 0 ]
