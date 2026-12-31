"""Each trigger grants at most one request. Two units released in one step are given to the two waiters
by two different Release events, not both by the first.

resources/resource.py:213-217 (returns None), resources/base.py:239-240
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PriorityResource(env, 2)


def holder():
    first, second = res.request(), res.request()
    yield first & second
    yield env.timeout(5)
    log.name(res.release(first), "first")
    log.name(res.release(second), "second")


def waiter(name):
    yield env.timeout(1)
    yield res.request()
    log(name, "granted")


env.process(holder())
for name in ("w1", "w2"):
    log.name(env.process(waiter(name)), name)
log.run()

log.show()
