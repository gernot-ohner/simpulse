"""In a FilterStore, a get that no item satisfies does not block the gets behind it: the scan goes on,
and the one in front keeps its place in the queue.

resources/store.py:196-204 (always returns True), resources/base.py:274-275
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
store = simpy.FilterStore(env)


def consumer(name, wanted):
    item = yield store.get(lambda item: item[0] == wanted)
    log(name, "got", item)


def producer():
    for item in ("b1", "a1"):
        yield env.timeout(1)
        store.put(item)


for name, wanted in (("wants-a", "a"), ("wants-b", "b")):
    log.name(env.process(consumer(name, wanted)), name)
env.process(producer())
log.run()

log.show()
