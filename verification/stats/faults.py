"""Plants one mistake at a time in the statistics and requires that a test notices (spec 4.8).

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
TESTS = ["stats_tests.blood", "estimate_tests.blood", "replications_tests.blood", "queueing_tests.blood"]
TIME_LIMIT = 600

S, E, R = "stats.blood", "estimate.blood", "replications.blood"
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
