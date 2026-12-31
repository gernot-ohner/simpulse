#!/usr/bin/env bash
# examples/process_communication/compare.sh [FIRST_SEED [COUNT]]; see examples/porting/compare.sh.
exec "$(dirname "$0")/../porting/compare.sh" process_communication "100 2000" "$@"
