"""Compares three ways to keep a PriorityStore: SimPy's heap, a heap with an insertion counter, and a
sorted list (bisect.insort). The last two are stable.

    python bench_prioritystore.py <4.1.2>/src

Prints microseconds per put and get, the best of three runs, for a store that holds `items` items.
"""
import bisect
import random
import sys
import time
from heapq import heappop, heappush
from itertools import count

sys.path.insert(0, sys.argv[1])
import simpy
from simpy.resources.store import PriorityItem, PriorityStore, Store


class Entry:
    __slots__ = ("item", "number")

    def __init__(self, item, number):
        self.item, self.number = item, number

    def __lt__(self, other):
        if self.item < other.item:
            return True
        if other.item < self.item:
            return False
        return self.number < other.number


class CounterStore(Store):
    def __init__(self, env):
        super().__init__(env)
        self.numbers = count()

    def _do_put(self, event):
        if len(self.items) < self._capacity:
            heappush(self.items, Entry(event.item, next(self.numbers)))
            event.succeed()

    def _do_get(self, event):
        if self.items:
            event.succeed(heappop(self.items).item)


class SortedStore(Store):
    def _do_put(self, event):
        if len(self.items) < self._capacity:
            bisect.insort(self.items, event.item)
            event.succeed()


def seconds(cls, size, wrap, cycles):
    env, rng = simpy.Environment(), random.Random(1)
    store = cls(env)
    first = sorted(wrap(rng.random()) for _ in range(size))  # a sorted list is a heap, too
    store.items.extend(Entry(item, next(store.numbers)) for item in first) if cls is CounterStore else store.items.extend(first)
    values = [wrap(rng.random()) for _ in range(cycles)]

    def user():
        for value in values:
            yield store.put(value)
            yield store.get()

    env.process(user())
    start = time.perf_counter()
    env.run()
    return time.perf_counter() - start


print(f"{'items':>8} {'type':>13} {'heap':>9} {'counter':>9} {'insort':>9}")
for size in (0, 10, 100, 1000, 10_000, 100_000):
    cycles = 40_000 if size <= 10_000 else 10_000
    for name, wrap in (("float", lambda x: x), ("PriorityItem", lambda x: PriorityItem(x, None))):
        best = [min(seconds(cls, size, wrap, cycles) for _ in range(3)) / cycles * 1e6
                for cls in (PriorityStore, CounterStore, SortedStore)]
        print(f"{size:8} {name:>13} " + " ".join(f"{t:9.2f}" for t in best), flush=True)
