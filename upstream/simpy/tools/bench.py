"""Times the common paths of one SimPy source tree.

    python bench.py <simpy source tree>/src [workload]

Prints one line per workload: its name and the seconds of CPU time it took. compare_bench.sh compares
two trees and counts instructions as well, which a busy machine hardly changes.
"""
import sys
import time

sys.path.insert(0, sys.argv[1])
import simpy

assert simpy.__file__.startswith(sys.argv[1]), simpy.__file__
N = 200_000


def resource(env):
    res = simpy.Resource(env, 1)
    for _ in range(N):
        with res.request() as req:
            yield req


def container(env):
    tank = simpy.Container(env, 10)
    for _ in range(N):
        yield tank.put(1)
        yield tank.get(1)


def store(env):
    shelf = simpy.Store(env, 10)
    for _ in range(N):
        yield shelf.put(1)
        yield shelf.get()


def preemptive(env):
    """Every second request preempts a user that is waiting."""
    res = simpy.PreemptiveResource(env, 1)

    def low():
        with res.request(priority=1) as req:
            try:
                yield req
                yield env.event()
            except simpy.Interrupt:
                pass

    for _ in range(N // 4):
        env.process(low())
        yield env.timeout(1)
        with res.request(priority=0) as req:
            yield req


def renege(env):
    """Gives up at the head of a queue of one, with the documented `with` idiom."""
    tank = simpy.Container(env, 10)
    for _ in range(N):
        with tank.get(1) as get:
            yield get | env.timeout(1)


def timeouts(env):
    for _ in range(N):
        yield env.timeout(1)


for load in (resource, container, store, preemptive, renege, timeouts):
    if load.__name__ not in (sys.argv[2:] or load.__name__):
        continue
    env = simpy.Environment()
    process = env.process(load(env))
    start = time.process_time()
    env.run()
    print(f"{load.__name__} {time.process_time() - start:.4f}")
    assert process.processed
