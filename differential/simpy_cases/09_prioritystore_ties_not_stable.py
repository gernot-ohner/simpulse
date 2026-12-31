"""Items of equal priority do not leave in the order in which they came: a b c d e go in, a c e b d
come out. The store is a binary heap without a counter, so ties are settled by the exact way in
which Python's heapq moves entries. The log shows the heap as it lies in `store.items`.

resources/store.py:152 and 158 (heappush, heappop)
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
store = simpy.PriorityStore(env)


def heap():
    return "heap=" + "".join(entry.item for entry in store.items)


def main():
    for name in "abcde":
        yield log.name(store.put(simpy.PriorityItem(1, name)), name)
        log("main", "has-put", name, heap())
    for _ in range(5):
        entry = yield store.get()
        log("main", "got", entry.item, heap())


env.process(main())
log.run()

log.show()
