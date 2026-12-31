#!/usr/bin/env bash
# Reproduces every number in the evaluation of the paper, prints each with the command that
# produced it, and writes them as LaTeX macros to paper/numbers.tex, which the paper reads.
#
# Run from anywhere:  paper/measure.sh [SECTION...]
# Sections: env size queue profile memory differential faults tests parallel wasm
# Without arguments all of them run, cheapest first. A section replaces only its own macros, so a
# single one can be repeated. `faults` and `tests` take many minutes; the others a few.
#
# BLOOD, PYTHON and NODE choose the tools (defaults: blood, .venv/bin/python, node).
# REPS is the number of interleaved timed runs (default 9), SIMPY_REPS that of SimPy (default 5).
#
# Wall-clock times are fit to publish only from a machine that does nothing else. The load average
# is recorded beside them (\LoadAverage), and instruction counts do not depend on it much.
set -euo pipefail
cd "$(dirname "$0")/.."

BLOOD=${BLOOD:-blood}
PYTHON=${PYTHON:-.venv/bin/python}
NODE=${NODE:-node}
REPS=${REPS:-9}
SIMPY_REPS=${SIMPY_REPS:-5}
export BLOOD PYTHON
OUT=paper/numbers.tex
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
touch "$OUT"

fail() { echo "FAIL: $*" >&2; exit 1; }
limit() { local s=$1; shift; perl -e 'alarm shift; exec @ARGV' "$s" "$@"; }

# put NAME VALUE COMMAND: prints the number and replaces its macro.
put() {
    printf '%-28s %-22s %s\n' "$1" "$2" "$3"
    grep -v "^\\\\newcommand{\\\\$1}" "$OUT" > "$TMP/out" || true
    printf '\\newcommand{\\%s}{%s}%% %s\n' "$1" "$2" "$3" >> "$TMP/out"
    LC_ALL=C sort "$TMP/out" > "$OUT"
}
median() { sort -n | awk '{ a[NR] = $1 } END { print (NR % 2) ? a[(NR + 1) / 2] : (a[NR / 2] + a[NR / 2 + 1]) / 2 }'; }
least() { sort -n | head -1; }
most() { sort -n | tail -1; }
field() { sed -n -e 's/^/ /' -e "s/.* $1=\([^ ]*\).*/\1/p" "$2"; }
group() { "$PYTHON" -I -c 'import sys; print(f"{float(sys.argv[1]):,.{int(sys.argv[2])}f}".replace(",", "{,}"))' "$1" "${2:-0}"; }
calc() { "$PYTHON" -I -c 'import sys; print(eval(sys.argv[1]))' "$1"; }

env_section() {
    put Cpu "$(sysctl -n machdep.cpu.brand_string)" "sysctl -n machdep.cpu.brand_string"
    put Cores "$(sysctl -n hw.ncpu)" "sysctl -n hw.ncpu"
    put PerfCores "$(sysctl -n hw.perflevel0.physicalcpu)" "sysctl -n hw.perflevel0.physicalcpu"
    put MemoryGiB "$(calc "$(sysctl -n hw.memsize) // 2**30")" "sysctl -n hw.memsize"
    put OsVersion "$(sw_vers -productVersion)" "sw_vers -productVersion"
    put BloodVersion "$("$BLOOD" --version | awk '{ print $2 }')" "blood --version"
    put PythonVersion "$("$PYTHON" -I --version | awk '{ print $2 }')" "python --version"
    put SimpyVersion "$("$PYTHON" -I -c 'from importlib.metadata import version; print(version("simpy"))')" "importlib.metadata.version('simpy')"
    put NodeVersion "$("$NODE" --version | tr -d v)" "node --version"
    put MeasuredOn "$(date +%Y-%m-%d)" "date +%Y-%m-%d"
    put Commit "\\texttt{$(git log -1 --format=%h -- '*.blood')}" "git log -1 --format=%h -- '*.blood'"
    put LoadAverage "$(sysctl -n vm.loadavg | awk '{ print $2 }')" "sysctl -n vm.loadavg (one minute, when env was measured)"
}

# Lines of source: blank lines and lines that are only a comment are left out.
code_lines() { cat "$@" | grep -v '^[[:space:]]*$' | grep -vc '^[[:space:]]*//'; }
size_section() {
    local library tests
    library=$(ls ./*.blood | grep -v -e '_tests\.blood$' -e package.blood -e workspace.blood)
    tests=$(ls ./*_tests.blood)
    # shellcheck disable=SC2086
    put LibraryLines "$(group "$(code_lines $library)")" "lines of *.blood in the root without tests, blanks and comment lines"
    # shellcheck disable=SC2086
    put TestLines "$(group "$(code_lines $tests)")" "the same for *_tests.blood in the root"
    put SimpyCases "$(ls differential/simpy_cases/[0-9]*.py | wc -l | tr -d ' ')" "ls differential/simpy_cases/[0-9]*.py | wc -l"
    put PlannedStatFaults "$("$PYTHON" -I - <<'P'
import ast
tree = ast.parse(open("verification/stats/faults.py").read())
print(next(len(n.value.elts) for n in tree.body if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == "FAULTS"))
P
)" "entries of FAULTS in verification/stats/faults.py"
    put LibraryFaults "$(sed -n '/^| Fault | Models that differ |/,/^$/p' docs/spec.md | grep '^| ' | grep -vc -e '^| Fault' -e '^| ---')" "rows of the table of planted faults in docs/spec.md 4.8"
    sed -n '/^| Fault | Models that differ |/,/^$/p' docs/spec.md | grep '^| ' | awk -F' [|] ' 'NR > 1 { sub(/ [|]$/, "", $2); gsub(",", "", $2); print $2 }' | grep -v '^---' > "$TMP/rows"
    put LibraryFaultsLogs "$(grep -c '^[1-9][0-9]*$' "$TMP/rows")" "rows of that table with a number greater than 0"
    put LibraryFaultsStop "$(grep -c '^the ' "$TMP/rows")" "rows of that table where the program stops or the run ends in an error"
    put LibraryFaultsRare "$(grep -c '^[1-3]$' "$TMP/rows")" "rows of that table with 1 to 3 models"
    put LibraryFaultsDiffZero "$(sed -n '/^| Fault | Models that differ |/,/^$/p' docs/spec.md | grep -c '| 0;')" "rows of that table with 0 models that differ"
}

# The queue: one source, one server, N customers, inputs from the generator of gg1.py with seed 7.
queue_section() {
    local n i
    "$BLOOD" build queue.main -o "$TMP/queue" > "$TMP/log" 2>&1 || { cat "$TMP/log"; fail "no build"; }
    for n in 1000 10000 100000; do
        limit 60 "$TMP/queue" "$n" > "$TMP/b"; limit 60 "$PYTHON" -I spike/simpy/gg1.py "$n" > "$TMP/s"
        for f in lindley_mismatches total_wait weighted_wait; do
            [ "$(field $f "$TMP/b")" = "$(field $f "$TMP/s")" ] || fail "$f differs at $n customers"
        done
    done
    n=1000000
    local load; load=$(sysctl -n vm.loadavg | awk '{ print $2 }')
    for ((i = 1; i <= REPS; i++)); do
        limit 60 /usr/bin/time -l "$TMP/queue" $n > "$TMP/b" 2> "$TMP/bt"
        field run_ms "$TMP/b" >> "$TMP/b_ms"
        awk '/maximum resident/ { print $1 }' "$TMP/bt" >> "$TMP/b_rss"
        awk '/instructions retired/ { print $1 }' "$TMP/bt" >> "$TMP/b_ins"
        if [ "$i" -le "$SIMPY_REPS" ]; then
            limit 200 /usr/bin/time -l "$PYTHON" -I spike/simpy/gg1.py $n > "$TMP/s" 2> "$TMP/st"
            field run_ms "$TMP/s" >> "$TMP/s_ms"
            awk '/maximum resident/ { print $1 }' "$TMP/st" >> "$TMP/s_rss"
            awk '/instructions retired/ { print $1 }' "$TMP/st" >> "$TMP/s_ins"
            limit 200 "$PYTHON" -I paper/bench_simpy.py $n > "$TMP/r"
            field run_ms "$TMP/r" >> "$TMP/r_ms"
            [ "$(field weighted_wait "$TMP/r")" = "$(field weighted_wait "$TMP/s")" ] || fail "bench_simpy.py differs"
        fi
    done
    for f in lindley_mismatches total_wait weighted_wait; do
        [ "$(field $f "$TMP/b")" = "$(field $f "$TMP/s")" ] || fail "$f differs at $n customers"
    done
    local b="queue.main $n (blood build queue.main, default flags)" s="spike/simpy/gg1.py $n" bms sms rms bins sins
    bms=$(median < "$TMP/b_ms") sms=$(median < "$TMP/s_ms") rms=$(median < "$TMP/r_ms")
    bins=$(median < "$TMP/b_ins") sins=$(median < "$TMP/s_ins")
    put QueueCustomers "$(group $n)" "argument of both programs"
    put QueueReps "$REPS" "REPS"
    put QueueSimpyReps "$SIMPY_REPS" "SIMPY_REPS"
    put QueueLoad "$load" "sysctl -n vm.loadavg, before the timed runs"
    put QueueMismatches "$(field lindley_mismatches "$TMP/b")" "$b, field lindley_mismatches"
    put QueueTotalWait "$(group "$(field total_wait "$TMP/b")")" "$b and $s, field total_wait (equal)"
    put QueueWakes "$(group "$(field events "$TMP/b")")" "$b, field events"
    put QueueSimpyEvents "$(group "$(field events "$TMP/s")")" "$s, field events"
    put QueueMs "$bms" "$b, field run_ms, median of $REPS"
    put QueueMsRange "$(least < "$TMP/b_ms")--$(most < "$TMP/b_ms")" "the same, least and most"
    put QueueSimpyMs "$(group "$sms")" "$s, field run_ms, median of $SIMPY_REPS"
    put QueueSimpyMsRange "$(group "$(least < "$TMP/s_ms")")--$(group "$(most < "$TMP/s_ms")")" "the same, least and most"
    put QueueSimpyRunMs "$(group "$rms")" "paper/bench_simpy.py $n (env.run()), median of $SIMPY_REPS"
    put QueueRatio "$(calc "round(min($sms, $rms) / $bms)")" "the smaller SimPy median over the median of simpulse"
    put QueueRssMB "$(calc "round($(median < "$TMP/b_rss") / 1e6)")" "/usr/bin/time -l $b, maximum resident set size, median"
    put QueueSimpyRssMB "$(calc "round($(median < "$TMP/s_rss") / 1e6)")" "/usr/bin/time -l $s, the same"
    put QueueInstr "$(calc "round($bins / 1e9, 2)")" "/usr/bin/time -l $b, instructions retired / 1e9, whole program"
    put QueueSimpyInstr "$(calc "round($sins / 1e9, 1)")" "/usr/bin/time -l $s, instructions retired / 1e9, whole program"
    put QueueInstrRatio "$(calc "round($sins / $bins)")" "ratio of the two"
}

# blood profile TARGET -- ARGS: instructions, allocations and buffer copies of the whole program.
profile_one() {
    local name=$1; shift
    limit 300 "$BLOOD" profile "$1" --no-checksum -- "${@:2}" > "$TMP/p" 2>&1 || { cat "$TMP/p"; fail "blood profile $*"; }
    local c="blood profile $1 --no-checksum -- ${*:2}"
    put "Prof${name}Instr" "$(sed -n 's/.*insns \([0-9.]*[A-Z]*\).*/\1/p' "$TMP/p" | sed 's/\([0-9.]*\)B$/\1\\,G/; s/\([0-9.]*\)M$/\1\\,M/')" "$c: insns"
    put "Prof${name}Allocs" "$(sed -n 's/.*allocs \([0-9.]*[A-Z]*\).*/\1/p' "$TMP/p")" "$c: allocs"
    put "Prof${name}Copies" "$(sed -n 's/.*buf-copies \([0-9.]*[A-Z]*\).*/\1/p' "$TMP/p")" "$c: buf-copies"
}
profile_section() {
    profile_one QueueHundredK queue.main 100000
    profile_one Queue queue.main 1000000
    profile_one Renege bench.main renege 1000000
    profile_one Fanout bench.main fanout 1000000
    profile_one Hold bench.single.main hold 1000000
    profile_one Spawn bench.single.main spawn 1000000
    profile_one Request bench.single.main request 1000000
}

memory_section() {
    local n
    "$BLOOD" build queue.main -o "$TMP/queue" > "$TMP/log" 2>&1 || fail "no build"
    for n in 100000 1000000; do
        limit 60 /usr/bin/time -l "$TMP/queue" $n > "$TMP/b" 2> "$TMP/bt"
        limit 200 /usr/bin/time -l "$PYTHON" -I spike/simpy/gg1.py $n > "$TMP/s" 2> "$TMP/st"
        local w=Million; [ $n = 100000 ] && w=HundredK
        put "Mem$w" "$(calc "round($(awk '/maximum resident/ { print $1 }' "$TMP/bt") / 1e6, 1)")" "/usr/bin/time -l queue.main $n, MB"
        put "MemSimpy$w" "$(calc "round($(awk '/maximum resident/ { print $1 }' "$TMP/st") / 1e6, 1)")" "/usr/bin/time -l spike/simpy/gg1.py $n, MB"
    done
}

differential_section() {
    limit 900 differential/run.sh > "$TMP/d" || { cat "$TMP/d"; fail "differential/run.sh"; }
    cat "$TMP/d"
    put DiffModels "$(group "$(sed -n 's/^models=\([0-9]*\) .*/\1/p' "$TMP/d")")" "differential/run.sh"
    put DiffDiffer "$(sed -n 's/^models=.*differ=\([0-9]*\) .*/\1/p' "$TMP/d")" "differential/run.sh"
    put DiffEntries "$(group "$(sed -n 's/^models=.*entries=\([0-9]*\)$/\1/p' "$TMP/d")")" "differential/run.sh"
    put ChurnModels "$(sed -n 's/^long models=\([0-9]*\) .*/\1/p' "$TMP/d")" "differential/churn.sh, by way of run.sh"
    put ChurnRounds "$(group "$(sed -n 's/^long models=.*rounds=\([0-9]*\) .*/\1/p' "$TMP/d")")" "differential/churn.sh"
    put ChurnDiffer "$(sed -n 's/^long models=.*differ=\([0-9]*\) .*/\1/p' "$TMP/d")" "differential/churn.sh"
    put ChurnEntries "$(group "$(sed -n 's/^long models=.*entries=\([0-9]*\)$/\1/p' "$TMP/d")")" "differential/churn.sh"
    put TreeModels "$(group "$(awk -F'[= ]' '/^condition trees/ { s += $3 } END { print s }' "$TMP/d")")" "differential/trees.sh, both sets of flags"
    put TreeDiffer "$(sed -n 's/^condition trees=.*differ=\([0-9]*\).*/\1/p' "$TMP/d" | awk '{ s += $1 } END { print s }')" "differential/trees.sh"
    limit 300 differential/simpy_cases/check.sh > "$TMP/c" || { cat "$TMP/c"; fail "check.sh"; }
    put CasesChecked "$(sed -n 's/^cases=\([0-9]*\) .*/\1/p' "$TMP/c")" "differential/simpy_cases/check.sh"
    put CasesDiffer "$(sed -n 's/.*differ=\([0-9]*\)$/\1/p' "$TMP/c")" "differential/simpy_cases/check.sh"
}

faults_section() {
    limit 5400 "$PYTHON" -I verification/stats/faults.py "$BLOOD" > "$TMP/f" 2>&1 || { cat "$TMP/f"; fail "verification/stats/faults.py"; }
    put StatFaultsPlanted "$(grep -c '^[0-9]*\. .* failed$' "$TMP/f")" "python verification/stats/faults.py"
    put StatFaultsCaught "$(grep '^[0-9]*\. .* failed$' "$TMP/f" | grep -vc ': 0 failed$')" "the same, faults with at least one failing test"
}

tests_section() {
    BLOOD_NO_VERDICT_CACHE=1 limit 3000 "$BLOOD" test > "$TMP/t" 2>&1 || { tail -40 "$TMP/t"; fail "blood test"; }
    local line; line=$(grep -E '^ok .*passed=' "$TMP/t" | tail -1)
    [ -n "$line" ] || { tail -40 "$TMP/t"; fail "blood test printed no summary"; }
    echo "$line"
    put TestsPassed "$(field passed <(echo " $line"))" "BLOOD_NO_VERDICT_CACHE=1 blood test"
    put TestsFailed "$(field failed <(echo " $line"))" "BLOOD_NO_VERDICT_CACHE=1 blood test"
    put TestsSkipped "$(field skipped <(echo " $line"))" "BLOOD_NO_VERDICT_CACHE=1 blood test"
}

# 32 replications of an M/M/2 queue of 20,000 customers, in turn and on 1, 2, 4 and 8 workers.
parallel_section() {
    local w names=(Turn One Two Four Eight) i=0
    "$BLOOD" build mmc.main -o "$TMP/mmc" > "$TMP/log" 2>&1 || fail "no build"
    : > "$TMP/bits"
    for w in 0 1 2 4 8; do
        : > "$TMP/m"
        for _ in 1 2 3 4 5; do limit 120 "$TMP/mmc" $w 32 20000 >> "$TMP/m"; done
        field bits "$TMP/m" >> "$TMP/bits"
        put "Par${names[i]}Ms" "$(field ms "$TMP/m" | median)" "mmc.main $w 32 20000, field ms, median of 5"
        i=$((i + 1))
    done
    put ParDistinctResults "$(sort -u "$TMP/bits" | wc -l | tr -d ' ')" "distinct values of the field bits over all 25 runs"
}

wasm_section() {
    put WasmBytes "$(group "$(wc -c < web/site/lab.wasm)")" "wc -c web/site/lab.wasm (web/build.sh: --opt 2 --lto full)"
    put WasmGzip "$(group "$(gzip -9 -c web/site/lab.wasm | wc -c)")" "gzip -9 -c web/site/lab.wasm | wc -c"
    limit 300 "$NODE" web/site/engine.test.mjs > "$TMP/e" || { cat "$TMP/e"; fail "engine.test.mjs"; }
    put WasmChecks "$(grep -c '^ok' "$TMP/e")" "node web/site/engine.test.mjs, lines that begin with ok"
    for _ in 1 2 3 4 5; do limit 60 "$NODE" paper/bench_wasm.mjs 1000000 3 2.7; done > "$TMP/w"
    put WasmMs "$(field ms "$TMP/w" | median)" "node paper/bench_wasm.mjs 1000000 3 2.7, field ms, median of 5"
    put WasmMismatches "$(field oracle_mismatches "$TMP/w" | most)" "the same, field oracle_mismatches, most"
    put WasmWakes "$(group "$(field wakes "$TMP/w" | most)")" "the same, field wakes"
    limit 60 "$NODE" paper/pictured_month.mjs > "$TMP/p"
    local pair
    for pair in MonthThree:three MonthFourMinutes:four_minutes MonthCut:cut MonthLongThree:long_three \
        MonthLongFourMinutes:long_four_minutes MonthLongCut:long_cut MonthLow:low MonthHigh:high MonthMismatches:mismatches; do
        put "${pair%%:*}" "$(field "${pair#*:}" "$TMP/p")" "node paper/pictured_month.mjs, field ${pair#*:}"
    done
}

[ $# -gt 0 ] || set -- env size profile memory queue parallel wasm differential tests faults
for section in "$@"; do
    echo "== $section"
    "${section}_section"
done
