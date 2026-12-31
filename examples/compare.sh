#!/usr/bin/env bash
# Runs the compare.sh of every ported SimPy example, each on COUNT seeds, and stops at the first
# that differs from its original. Run from anywhere:  examples/compare.sh [COUNT]   (default 200)
# BLOOD and PYTHON choose the tools; see examples/porting/compare.sh.
set -euo pipefail
cd "$(dirname "$0")"

COUNT=${1:-200}
for name in bank_renege carwash gas_station movie_renege machine_shop process_communication; do
    "$name/compare.sh" 1001 "$COUNT"
done
# This one draws nothing: its seeds are horizons and begin at 1.
event_latency/compare.sh 1 "$COUNT"
echo "all ported examples print what SimPy prints"
