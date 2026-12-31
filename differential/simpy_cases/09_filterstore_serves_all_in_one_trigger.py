"""One processed put can serve several gets of a FilterStore, because the scan never stops early. With
two puts in one step, the first event serves both gets; a plain Store serves one per event
(09_store_one_get_per_trigger).

resources/store.py:204, resources/base.py:279
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
store = simpy.FilterStore(env)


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
