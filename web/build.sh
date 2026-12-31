#!/usr/bin/env bash
# Builds web/site/lab.wasm from the package web/lab and checks it in node.
# Run from anywhere:  web/build.sh
# BLOOD, BLOOD_WASM_LD and NODE choose the tools (defaults: blood, wasm-ld, node).
# The linker has to come from LLVM 21 or later.
set -euo pipefail
cd "$(dirname "$0")/.."

BLOOD=${BLOOD:-blood}
NODE=${NODE:-node}
export BLOOD_WASM_LD=${BLOOD_WASM_LD:-wasm-ld}

# `--lto full` puts the whole program into one unit before it is optimised. By default a small function of
# the kernel is copied into the caller only if both are in the same part of the program or the copy is under a
# limit, which made this engine 13 % slower than the one before records were used again. `--opt 2` gives the
# same speed as the default `--opt 3` and a smaller file. See docs/performance.md, "In the browser".
"$BLOOD" build lab --opt 2 --lto full --target wasm32-unknown-unknown --emit cdylib -o web/site/lab.wasm
echo "web/site/lab.wasm: $(wc -c < web/site/lab.wasm | tr -d ' ') bytes, $(gzip -9 -c web/site/lab.wasm | wc -c | tr -d ' ') gzipped"
web/sources.sh > web/site/lab.wasm.sources
"$NODE" web/site/engine.test.mjs
