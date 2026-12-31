"""Waiting requests are served by priority, the smaller number first, and by request time among equals.
The unit's current user is never disturbed, and neither is one that got a free unit at the same
instant at which a better request came: whoever calls request() first has it.

resources/resource.py:135, 165 and 213-217, resources/base.py:55 (granted in the call)
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PriorityResource(env, 1)


def user(name, at, priority):
    yield env.timeout(at)
    with res.request(priority=priority) as req:
        yield req
        log(name, "granted", f"priority={priority}")
        yield env.timeout(5)


for name, at, priority in (("a", 0, 9), ("b", 0, 1), ("c", 1, 2), ("d", 2, 0), ("e", 3, 1), ("f", 3, 2)):
    log.name(env.process(user(name, at, priority)), name)
log.run()

log.show()
