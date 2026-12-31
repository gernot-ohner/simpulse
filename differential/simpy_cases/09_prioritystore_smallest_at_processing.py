"""A PriorityStore hands out its smallest item at the moment of the trigger. After put(5) and put(1) in
one step, the event of the first put serves the waiting get, and it serves it with 1.

resources/store.py:150-159, resources/base.py:54
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
store = simpy.PriorityStore(env)


def consumer():
    for _ in range(2):
        item = yield store.get()
        log("consumer", "got", item)


def producer():
    yield env.timeout(1)
    log.name(store.put(5), "5")
    log.name(store.put(1), "1")


env.process(consumer())
env.process(producer())
log.run()

log.show()
