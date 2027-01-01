"""Plants one mistake at a time in the statistics and the experiments, and requires that a test notices (spec 4.8).

    python3 -I verification/stats/faults.py [BLOOD] [FAULT ...]

BLOOD is the compiler, by default ~/.blood/bin/blood; FAULT selects faults by number. The
mistakes go into a copy of the library in a temporary directory, never into the sources. The
unchanged copy has to pass first. A fault whose text is no longer found is an error, so the
list cannot go stale unnoticed.
"""

import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TESTS = [
    "src/stats_tests.blood", "src/estimate_tests.blood", "src/replications_tests.blood", "src/queueing_tests.blood",
    "src/stream_relations_tests.blood", "src/experiment_tests.blood", "src/parallel_tests.blood",
]
TIME_LIMIT = 600

S, E, R = "src/stats.blood", "src/estimate.blood", "src/replications.blood"
X, P, G = "src/experiment.blood", "src/parallel.blood", "src/rng.blood"
FAULTS = [
    ("variance divides by n", S, [("t.spread / (t.n - 1).to_f64()", "t.spread / t.n.to_f64()")]),
    ("tally does not subtract the first number", S, [("origin: x, offset: 0.0, spread", "origin: 0.0, offset: x, spread")]),
    ("merge forgets the distance between the means", S, [(" + gap * gap * t.n.to_f64() * share", "")]),
    ("close does not count the last interval", S, [
        ("    w.close(now)?\n    w.current = value", "    w.count_to(now)?\n    w.current = value"),
        ("pub fn TimeWeighted.close(mut w: TimeWeighted, now: f64) fails { BadTime } {",
         "pub fn TimeWeighted.close(mut w: TimeWeighted, now: f64) fails { BadTime } { check_time(w.last, now)? }\n\n"
         "priv fn TimeWeighted.count_to(mut w: TimeWeighted, now: f64) fails { BadTime } {"),
    ]),
    ("an interval is weighted by the new value", S, [("    w.close(now)?\n    w.current = value", "    w.current = value\n    w.close(now)?")]),
    ("time-weighted variance ignores how long the past lasted", S, [("gap * gap * held * (before / (now - w.start))", "gap * gap * held")]),
    ("a value that lasts no time counts for the extremes", S, [("    if held == 0.0 { return }\n", "")]),
    ("a time that goes back is accepted", S, [("if !(now >= last) || !std.f64.is_finite(now)", "if !std.f64.is_finite(now)")]),
    ("reset forgets the current value", S, [("w = TimeWeighted.new(now, w.current)", "w = TimeWeighted.new(now, 0.0)")]),
    ("the warm-up cuts the tally and not the area", S, [("            w.reset(from)?\n", ""), ("    if !warm { w.reset(from)? }\n", "")]),
    ("the warm-up cut leaves out an observation at its end", S, [("o.key == key && o.time >= from", "o.key == key && o.time > from")]),
    ("the area starts at the first change after the warm-up", S, [("            w.reset(from)?\n", "            w.reset(o.time)?\n")]),
    ("normal quantile for t", E, [("t_critical(level, count - 1)? * standard_error", "t_critical(level, 1000000000)? * standard_error")]),
    ("one-sided for two-sided", E, [("t_critical(level, count - 1)? * standard_error", "t_critical(2.0 * level - 1.0, count - 1)? * standard_error")]),
    ("n degrees of freedom for n - 1", E, [("t_critical(level, count - 1)? * standard_error", "t_critical(level, count)? * standard_error")]),
    ("standard deviation for standard error", E, [("std.f64.sqrt(variance / count.to_f64())", "std.f64.sqrt(variance)")]),
    ("paired difference with the wrong sign", E, [("t.add(a[i] - b[i])", "t.add(b[i] - a[i])")]),
    ("replications to reach counts those already made", E, [("    enough - e.count\n", "    enough\n")]),
    ("a wrong coefficient for 100 or more degrees of freedom", E, [("s * (1.0 / 24.0 +", "s * (1.0 / 12.0 +")]),
    ("the first replication is left out", R, [("one(i)?", "one(i + 1)?")]),
    ("results are kept in the order in which they were finished", P, [
        ("    let next = std.sync.Atomic.new(0u64)\n", "    let next = std.sync.Atomic.new(0u64)\n    let finished = std.sync.Atomic.new(0u64)\n"),
        ("mine.push((index, result))", "mine.push((finished.fetch_add(1, std.sync.Ordering.AcqRel), result))"),
    ]),
    ("the index of a replication is that of its worker", P, [
        ("for _ in 0..std.num.min(workers", "for worker in 0..std.num.min(workers"),
        ("one(e.replication(index))", "one(e.replication(worker))"),
    ]),
    ("two replications share their random numbers", X, [("s.reset_to_substream(r.index)", "s.reset_to_substream(r.index / 2)")]),
    ("replication n uses substream n + 1", X, [("s.reset_to_substream(r.index)", "s.reset_to_substream(r.index + 1)")]),
    ("all streams of a replication are the same", X, [("RngStream.nth(r.seed, n)", "RngStream.nth(r.seed, 0)")]),
    ("workers forget the warm-up", P, [("one(e.replication(index))", "one(Replication { warm_up: 0.0, ..e.replication(index) })")]),
    ("nobody cuts the warm-up", X, [("report.tally(key, r.warm_up)", "report.tally(key, 0.0)")]),
    ("each estimate is that of the first measure", X, [("tallies[k].add(measures[k].value)", "tallies[k].add(measures[0].value)")]),
    ("an estimate is looked up without its name", X, [("if e.name == name { return", "if e.name != \"\" { return")]),
    ("the failure of a worker is dropped", P, [
        (".Some(.Err(error)) => fail .Failed { replication: records.len(), reason: \"$error\" },", ".Some(.Err(_)) => {}"),
    ]),
    ("any failure stops all workers", P, [("if index > failed.load(std.sync.Ordering.Acquire)", "if failed.load(std.sync.Ordering.Acquire) != std.u64.MAX")]),
    ("the work goes on after a failure", P, [("if result is .Err(_) { lower(failed, index) }", "")]),
    ("an antithetic stream gives the plain numbers", G, [("if s.antithetic { 1.0 - u } else { u }\n}\n\npriv fn RngStream.next_on_tape", "u\n}\n\npriv fn RngStream.next_on_tape")]),
    ("every stream of a seed is its first one", G, [("RngStream.new(seed.stream(n))", "RngStream.new(seed)")]),
]


def run(blood, copy):
    """The names of the tests that failed, and whether everything passed."""
    command = [blood, "test", *TESTS, "--release"]
    done = subprocess.run(command, cwd=copy, capture_output=True, text=True, timeout=TIME_LIMIT)
    text = done.stdout + done.stderr
    failed = re.findall(r"^simpulse\.(.*?) \(depth \d+, \w+\) \S+\n  (?:fail|timeout|trap)", text, re.M)
    return failed, done.returncode == 0, text


def main():
    args = sys.argv[1:]
    blood = args.pop(0) if args and not args[0].isdigit() else str(Path.home() / ".blood/bin/blood")
    chosen = [int(a) for a in args] or range(1, len(FAULTS) + 1)
    survived = []
    with tempfile.TemporaryDirectory() as directory:
        copy = Path(directory) / "simpulse"
        shutil.copytree(ROOT, copy, ignore=shutil.ignore_patterns(".git", ".claude", ".venv", ".blood"))
        failed, passed, text = run(blood, copy)
        if not passed:
            sys.exit("the tests fail without a fault:\n" + text)
        for number in chosen:
            name, file, edits = FAULTS[number - 1]
            source = (ROOT / file).read_text()
            changed = source
            for old, new in edits:
                if changed.count(old) != 1:
                    sys.exit(f"fault {number} ({name}): found {changed.count(old)} times: {old!r}")
                changed = changed.replace(old, new)
            (copy / file).write_text(changed)
            failed, passed, text = run(blood, copy)
            (copy / file).write_text(source)
            if passed:
                survived.append(name)
            elif not failed:
                sys.exit(f"fault {number} ({name}) did not get as far as a failing test:\n{text}")
            print(f"{number}. {name}: {len(failed)} failed" + "".join(f"\n     - {t}" for t in failed), flush=True)
    if survived:
        sys.exit("survived: " + "; ".join(survived))


main()
