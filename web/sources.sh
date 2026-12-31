#!/usr/bin/env bash
# Prints a fingerprint of every source file web/site/lab.wasm is built from: the library
# (the workspace root, without its tests) and the package web/lab (without its tests).
# web/build.sh records it in web/site/lab.wasm.sources; `web/sources.sh --check` fails when
# the sources have changed since, which means lab.wasm must be rebuilt with web/build.sh.
set -euo pipefail
cd "$(dirname "$0")/.."

fingerprint() {
    { ls ./*.blood web/lab/*.blood | grep -v '_tests\.blood$' | LC_ALL=C sort; } |
        while read -r file; do
            printf '%s %s\n' "$(shasum -a 256 < "$file" | cut -d' ' -f1)" "${file#./}"
        done | shasum -a 256 | cut -d' ' -f1
}

if [ "${1:-}" = "--check" ]; then
    recorded=$(cat web/site/lab.wasm.sources)
    current=$(fingerprint)
    if [ "$recorded" != "$current" ]; then
        echo "web/site/lab.wasm is older than its sources: run web/build.sh and commit the result" >&2
        echo "  recorded $recorded" >&2
        echo "  current  $current" >&2
        exit 1
    fi
    echo "web/site/lab.wasm matches its sources"
else
    fingerprint
fi
