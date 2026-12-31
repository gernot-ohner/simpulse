"""Each processed StorePut event serves at most one waiting get. After two puts in one step, the first
event serves the first get only, although two items are there; the second serves the second.

resources/store.py:110-113 (returns None), resources/base.py:279-280
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
store = simpy.Store(env)


def consumer(name):
    item = yield store.get()
    log(name, "got", item)


def producer():
    yield env.timeout(1)
    log.name(store.put("x"), "x")
    log.name(store.put("y"), "y")


for name in ("g1", "g2"):
    log.name(env.process(consumer(name)), name)
env.process(producer())
log.run()

log.show()
