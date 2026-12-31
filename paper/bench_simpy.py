"""The queue of spike/simpy/gg1.py, driven by SimPy's own loop.

Usage: python bench_simpy.py N
gg1.py calls env.step() from a Python loop and counts the steps, which costs SimPy time that a
user of SimPy would not spend. This script takes the inputs from gg1.py, runs the same processes
with env.run(), and times that. It prints one line of key=value fields.
"""
import importlib.util
import sys
import time
from pathlib import Path

import simpy

GG1 = Path(__file__).resolve().parents[1] / "spike" / "simpy" / "gg1.py"
spec = importlib.util.spec_from_file_location("gg1", GG1)
gg1 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gg1)


def main(n):
    gaps, services = gg1.inputs(n, 7)
    env = simpy.Environment()
    server = simpy.Resource(env, capacity=1)
    waits = [0] * n

    def customer(i):
        arrived = env.now
        with server.request() as req:
            yield req
            waits[i] = env.now - arrived
            yield env.timeout(services[i])

    def source():
        for i in range(n):
            yield env.timeout(gaps[i])
            env.process(customer(i))

    env.process(source())
    t0 = time.perf_counter()
    env.run()
    run_ms = round((time.perf_counter() - t0) * 1000)

    w, bad = 0, 0
    for i in range(n):
        if i > 0:
            w = max(0, w + services[i - 1] - gaps[i])
        bad += waits[i] != w
    total = float(sum(waits))
    weighted = float(sum(w * (i + 1) for i, w in enumerate(waits)))
    print(f"customers={n} lindley_mismatches={bad} total_wait={total} weighted_wait={weighted} run_ms={run_ms}")


main(int(sys.argv[1]) if len(sys.argv) > 1 else 1000)
