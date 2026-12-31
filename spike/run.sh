#!/usr/bin/env bash
# Reproduces every claim the spec takes from the M0 feasibility spike.
# Run from anywhere:  spike/run.sh
# BLOOD and PYTHON choose the tools (defaults: blood, .venv/bin/python).
set -euo pipefail
cd "$(dirname "$0")/.."

BLOOD=${BLOOD:-blood}
PYTHON=${PYTHON:-.venv/bin/python}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }
step() { printf '\n== %s\n' "$*"; }
field() { tr ' ' '\n' <<<"$1" | sed -n "s/^$2=//p"; }

# Copies the spike packages to a scratch directory, as a workspace of their own without the
# library, and prints its path.
scratch_copy() {
    local dst="$TMP/$1"
    mkdir -p "$dst/spike"
    # Only the spike packages are copied, so only they are members. The list is written
    # here, not filtered out of workspace.blood: a member added to the workspace later would
    # otherwise stay in the copy without its files and change what the compiler refuses.
    {
        echo 'Workspace {'
        echo '    members: ["spike/tasks", "spike/process", "spike/services", "spike/copies"]'
        grep -E '^ *toolchain:' workspace.blood
        echo '}'
    } > "$dst/workspace.blood"
    cp -R spike/tasks spike/process spike/services spike/copies "$dst/spike/"
    echo "$dst"
}

step "workspace: check and tests"
"$BLOOD" check
"$BLOOD" test

step "programs the compiler must refuse"
for case in spike/refused/*.blood.txt; do
    into=$(sed -n 's|^// into: ||p' "$case")
    expect=$(sed -n 's|^// expect: ||p' "$case")
    name=$(basename "$case" .blood.txt)
    dst=$(scratch_copy "refused_$name")
    cp "$case" "$dst/$into/refused_case.blood"
    if out=$(cd "$dst" && "$BLOOD" check 2>&1); then fail "$name was accepted"; fi
    grep -qF -- "$expect" <<<"$out" || fail "$name was refused, but not with: $expect"
    echo "refused as expected: $name ($expect)"
done

step "VM engine limits"
dst=$(scratch_copy vm_limits)
sed -i.bak '/^@skip/d' "$dst/spike/tasks/limits_tests.blood"
out=$(cd "$dst" && "$BLOOD" test -k "vm limit" --engine vm 2>&1 || true)
grep -q "VM byte cap spent" <<<"$out" || fail "100 processes x 300 holds did not hit the VM byte cap"
grep -q "host_depth_limit" <<<"$out" || fail "4000 processes did not hit the VM depth limit"
echo "VM refused both workloads: byte cap and host depth limit"

step "match move copies every owned binding but the last"
dst=$(scratch_copy copy_trap)
sed -i.bak '/^@skip/d' "$dst/spike/copies/copies_tests.blood"
out=$(cd "$dst" && "$BLOOD" test copies_spike --engine native 2>&1 || true)
grep -q "passed=1 failed=1" <<<"$out" || fail "expected the list-last test to pass and the list-first test to fail"
grep -q "buffer_copy_budget_exceeded" <<<"$out" || fail "a list bound before the last binding was not copied"
echo "list bound last: moved; list bound first: copied on every step (budget trap)"

step "deterministic runner in a compiled binary (sleeps about 6 s)"
"$BLOOD" build tasks_spike.main --release -o "$TMP/tasks_spike" 2>&1 | tail -1
out=$("$TMP/tasks_spike" native)
echo "$out"
grep -qx "order=1@0 2@0 3@0 " <<<"$out" || fail "expected fork order with the clock at zero"
wall=$(sed -n 's/^wall_millis=//p' <<<"$out")
[ "$wall" -ge 5900 ] || fail "expected the sleeps to take wall-clock time, got $wall ms"

step "thread-backed processes on PoolTasks"
limit=$("$TMP/tasks_spike" threads 2 1 | sed -n 's/.*carrier_limit=\([0-9]*\).*/\1/p')
"$TMP/tasks_spike" threads $((limit - 1)) 50 | tail -1
code=0
( perl -e 'alarm shift; exec @ARGV' 10 "$TMP/tasks_spike" threads "$limit" 50 >/dev/null 2>&1 ) 2>/dev/null || code=$?
[ "$code" -eq 142 ] || fail "expected $limit processes to hang (exit 142 from the 10 s alarm), got exit $code"
echo "procs=$limit hung and was stopped after 10 s, as expected (carrier_limit=$limit)"

step "SimPy 4.1: event priorities"
[ -x "$PYTHON" ] || fail "no SimPy environment at $PYTHON; see docs/maintaining.md"
"$PYTHON" -I spike/simpy/priority.py

step "SimPy 4.1: machines that break down, for machine_tests.blood"
"$PYTHON" -I spike/simpy/machines.py

step "the same queue in SimPy and in the state-machine prototype"
"$BLOOD" build process_spike.main --release -o "$TMP/process_spike" 2>&1 | tail -1
n=200000
ours=$("$TMP/process_spike" "$n" chained)
theirs=$("$PYTHON" -I spike/simpy/gg1.py "$n")
echo "blood: $ours"
echo "simpy: $theirs"
[ "$(field "$ours" lindley_mismatches)" = 0 ] || fail "prototype disagrees with the Lindley recursion"
[ "$(field "$theirs" lindley_mismatches)" = 0 ] || fail "SimPy disagrees with the Lindley recursion"
for key in total_wait weighted_wait; do
    [ "$(field "$ours" "$key")" = "$(field "$theirs" "$key")" ] || fail "$key differs"
done

step "the Stepper trait against the original process trait (OPEN-9)"
"$TMP/process_spike" 2000000 chained | sed -E 's/ total_wait=[^ ]+ weighted_wait=[^ ]+//'
out=$("$TMP/process_spike" 2000000 steps)
echo "$out"
[ "$(field "$out" lindley_mismatches)" = 0 ] || fail "the Stepper run disagrees with the Lindley recursion"

step "doubles against integer ticks on a generic event list (OPEN-3)"
out=$("$TMP/process_spike" 10000000 clock)
echo "$out"
[ "$(field "$out" same)" = true ] || fail "the two time types executed different numbers of events"

step "a random stream in a field against one in a service (OPEN-7)"
"$BLOOD" build services_spike.main --release -o "$TMP/services_spike" 2>&1 | tail -1
out=$("$TMP/services_spike" 20000000)
echo "$out"
[ "$(field "$out" same)" = true ] || fail "the two streams drew different numbers"

step "host access from tests (OPEN-10)"
out=$("$BLOOD" test -k "a test can" --engine vm 2>&1 || true)
[ "$(grep -c "host effects require native execution" <<<"$out")" = 2 ] || fail "expected the VM engine to refuse both host tests"
echo "native engine ran both host tests (above); the VM engine refused both"

printf '\nall spike checks passed\n'
