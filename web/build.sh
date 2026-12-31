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

"$BLOOD" build lab --target wasm32-unknown-unknown --emit cdylib -o web/site/lab.wasm
echo "web/site/lab.wasm: $(wc -c < web/site/lab.wasm | tr -d ' ') bytes, $(gzip -9 -c web/site/lab.wasm | wc -c | tr -d ' ') gzipped"
web/sources.sh > web/site/lab.wasm.sources
"$NODE" web/site/engine.test.mjs
