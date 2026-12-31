#!/usr/bin/env bash
# examples/carwash/compare.sh [FIRST_SEED [COUNT]]; see examples/porting/compare.sh.
exec "$(dirname "$0")/../porting/compare.sh" carwash "20 1000" "$@"
