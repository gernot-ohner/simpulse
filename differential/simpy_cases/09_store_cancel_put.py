"""A waiting put that is cancelled never delivers its item, and the puts behind it move up.

resources/base.py:80-81
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
store = simpy.Store(env, capacity=1)
store.put("first")
cancelled = store.put("cancelled")
log.name(store.put("last"), "last")


def main():
    yield env.timeout(1)
    cancelled.cancel()
    for _ in range(2):
        item = yield store.get()
        log("main", "got", item)


env.process(main())
log.run()

log.show()
