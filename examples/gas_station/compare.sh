#!/usr/bin/env bash
# examples/gas_station/compare.sh [FIRST_SEED [COUNT]]; see examples/porting/compare.sh.
exec "$(dirname "$0")/../porting/compare.sh" gas_station "1000 50000" "$@"
