#!/usr/bin/env bash
# examples/movie_renege/compare.sh [FIRST_SEED [COUNT]]; see examples/porting/compare.sh.
exec "$(dirname "$0")/../porting/compare.sh" movie_renege "120 240" "$@"
