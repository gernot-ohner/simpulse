#!/usr/bin/env bash
# Compares the speed of two SimPy source trees on macOS:  compare_bench.sh <4.1.2>/src <patched>/src
# Three runs of each workload per tree, in turns: CPU seconds, and instructions of the whole process
# (`time -l`), of which the least is compared. Writes __pycache__ into both trees. PYTHON chooses the interpreter.
set -euo pipefail
PYTHON=${PYTHON:-python3}
here=$(cd "$(dirname "$0")" && pwd)
export PYTHONHASHSEED=0
"$PYTHON" -m compileall -q "$1" "$2" # else one tree may pay for its compilation in every run
out=$(mktemp); trap 'rm -f "$out"' EXIT

run() { # tree workload -> "seconds millions-of-instructions"
    local seconds
    seconds=$(/usr/bin/time -l -o "$out" "$PYTHON" -B "$here/bench.py" "$1" "$2" | cut -d' ' -f2)
    echo "$seconds $(awk '/instructions retired/ {printf "%.0f", $1 / 1e6}' "$out")"
}

printf '%-11s %-24s %-24s %10s %10s %8s\n' workload "CPU s, 4.1.2" "CPU s, patched" "M instr" "patched" change
for load in resource container store preemptive renege timeouts; do
    old="" new="" least_old="" least_new=""
    for _ in 1 2 3; do
        read -r s i < <(run "$1" $load); old+="${s:0:5} "; [ -z "$least_old" ] || [ "$i" -lt "$least_old" ] && least_old=$i
        read -r s i < <(run "$2" $load); new+="${s:0:5} "; [ -z "$least_new" ] || [ "$i" -lt "$least_new" ] && least_new=$i
    done
    printf '%-11s %-24s %-24s %10d %10d %+7.1f%%\n' $load "$old" "$new" "$least_old" "$least_new" \
        "$(echo "scale=6; ($least_new / $least_old - 1) * 100" | bc)"
done
