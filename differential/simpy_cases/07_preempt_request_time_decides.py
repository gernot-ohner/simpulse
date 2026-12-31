"""The time in the key is the time of the request, not the time of the grant. Both users were granted
at 3.0; the one that asked later is the victim, although the two have used the resource equally long.

resources/resource.py:132-135, resources/resource.py:216 (usage_since is not in the key)
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PreemptiveResource(env, 2)


def user(name, at, priority, hold):
    yield env.timeout(at)
    try:
        with res.request(priority=priority) as req:
            yield req
            log(name, "granted")
            yield env.timeout(hold)
    except simpy.Interrupt as interrupt:
        log(name, "preempted", f"since={interrupt.cause.usage_since}")


plan = (("x", 0, 5, 3), ("y", 0, 5, 3), ("asked-at-1", 1, 5, 20), ("asked-at-2", 2, 5, 20), ("high", 4, 0, 1))
for name, *rest in plan:
    log.name(env.process(user(name, *rest)), name)
log.run()

log.show()
