"""Every trigger (a get() call or a processed put) tries all waiting gets again, oldest first, and each
of them tests the items from the oldest to the first that matches. The log shows every filter call.

resources/base.py:270-280, resources/store.py:199-204
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
store = simpy.FilterStore(env)
store.items = ["a1", "a2"]


def consumer(name, wanted):
    def test(item):
        log(name, "tests", item)
        return item[0] == wanted

    item = yield store.get(test)
    log(name, "got", item)


def producer():
    yield env.timeout(1)
    store.put("b1")


for name, wanted in (("g1", "c"), ("g2", "b"), ("g3", "a")):
    log.name(env.process(consumer(name, wanted)), name)
env.process(producer())
log.run()

log.show()
