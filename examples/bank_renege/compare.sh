#!/usr/bin/env bash
# examples/bank_renege/compare.sh [FIRST_SEED [COUNT]]; see examples/porting/compare.sh.
exec "$(dirname "$0")/../porting/compare.sh" bank_renege "5 200" "$@"
