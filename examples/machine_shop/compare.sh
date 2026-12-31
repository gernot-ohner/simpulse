#!/usr/bin/env bash
# examples/machine_shop/compare.sh [FIRST_SEED [COUNT]]; see examples/porting/compare.sh.
exec "$(dirname "$0")/../porting/compare.sh" machine_shop "4 12" "$@"
