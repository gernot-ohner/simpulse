#!/usr/bin/env bash
# Compares the example with independent.py, which is the same shop in plain Python: first part by part on
# the same draws, then the printed answer on random numbers of its own.
# Run from anywhere:  examples/flow_line/check.sh [RUNS]   (runs on the Python side, default 20)
# BLOOD and PYTHON choose the tools (defaults: blood, python3). Exits 1 if anything differs.
set -euo pipefail
cd "$(dirname "$0")/../.."

independent() { "${PYTHON:-python3}" -I examples/flow_line/independent.py "$@"; }

"${BLOOD:-blood}" run flow_line.replay.main | independent replay
"${BLOOD:-blood}" run flow_line.main | independent table "${1:-20}"
