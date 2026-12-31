"""Runs the recorded cases of differential/simpy_cases against a SimPy source tree.

    python run_cases.py <simpy source tree>/src [--diff FILE]

Prints the cases whose log differs from the recorded log of SimPy 4.1.2, with the number of removed
and added lines. --diff writes the full unified diff. Needs Python 3.11, as the recorded logs do.
"""
import difflib
import pathlib
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

CASES = pathlib.Path(__file__).resolve().parents[3] / "differential" / "simpy_cases"
# -I keeps the environment out, as check.sh does; the tree under test goes to the front of the path.
WRAPPER = (
    "import sys, runpy; src, case = sys.argv[1:]; sys.path.insert(0, src); import simpy; "
    "assert simpy.__file__.startswith(src + '/'), simpy.__file__; runpy.run_path(case, run_name='__main__')"
)


def run(src, case):
    done = subprocess.run(
        [sys.executable, "-I", "-B", "-c", WRAPPER, src, str(case)],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=60,
    )
    return done.stdout + (f"exit status {done.returncode}\n" if done.returncode else "")


def main():
    src = str(pathlib.Path(sys.argv[1]).resolve())
    cases = sorted(CASES.glob("[0-9]*.py"))
    with ThreadPoolExecutor(8) as pool:
        logs = list(pool.map(lambda case: run(src, case), cases))
    changed, full = 0, []
    for case, log in zip(cases, logs):
        expected = (CASES / "expected" / f"{case.stem}.txt").read_text()
        diff = list(difflib.unified_diff(
            expected.splitlines(True), log.splitlines(True), f"4.1.2/{case.stem}", f"patched/{case.stem}"))
        if diff:
            changed += 1
            full += diff
            minus = sum(line[0] == "-" for line in diff[2:])
            plus = sum(line[0] == "+" for line in diff[2:])
            print(f"changed {case.stem} -{minus} +{plus}")
    print(f"cases={len(cases)} changed={changed}")
    if "--diff" in sys.argv:
        pathlib.Path(sys.argv[sys.argv.index("--diff") + 1]).write_text("".join(full) or "no log changed\n")


main()
