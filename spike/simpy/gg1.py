"""The spike's single-server FIFO queue in SimPy, on the same inputs as process_spike.

Usage: python gg1.py N
Prints one line of key=value fields. run_ms times the event loop only.
"""
import sys
import time

import simpy

MASK = (1 << 64) - 1


def lcg(x):
    return (x * 6364136223846793005 + 1442695040888963407) & MASK


def inputs(n, seed):
    state, gaps, services = seed, [], []
    for _ in range(n):
        state = lcg(state)
        gaps.append(((state >> 33) % 10) + 1)
        state = lcg(state)
        services.append(((state >> 33) % 9) + 1)
    return gaps, services


def main(n):
    gaps, services = inputs(n, 7)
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
    steps = 0
    t0 = time.perf_counter()
    try:
        while True:
            env.step()
            steps += 1
    except simpy.core.EmptySchedule:
        pass
    run_ms = round((time.perf_counter() - t0) * 1000)

    # Lindley recursion on the same inputs.
    w, bad = 0, 0
    for i in range(n):
        if i > 0:
            w = max(0, w + services[i - 1] - gaps[i])
        bad += waits[i] != w
    total = float(sum(waits))
    weighted = float(sum(w * (i + 1) for i, w in enumerate(waits)))
    print(
        f"customers={n} events={steps} lindley_mismatches={bad} "
        f"total_wait={total} weighted_wait={weighted} run_ms={run_ms}"
    )


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 100000)
