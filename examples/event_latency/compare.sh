#!/usr/bin/env bash
# examples/event_latency/compare.sh [FIRST_SEED [COUNT]]; see examples/porting/compare.sh.
# The example draws nothing, so what varies is the horizon: the number of the seed, and ten
# times that.
exec "$(dirname "$0")/../porting/compare.sh" event_latency "seed seed0" "${1:-1}" "${2:-200}"
