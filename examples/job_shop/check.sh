#!/usr/bin/env bash
# Compares what the example prints with independent.py, which computes the same shop in plain Python.
# Run from anywhere:  examples/job_shop/check.sh [YEARS]   (years on the Python side, default 100)
# BLOOD and PYTHON choose the tools (defaults: blood, python3). Exits 1 if a number differs.
set -euo pipefail
cd "$(dirname "$0")/../.."

"${BLOOD:-blood}" run job_shop.main | "${PYTHON:-python3}" -I examples/job_shop/independent.py "${1:-100}"
