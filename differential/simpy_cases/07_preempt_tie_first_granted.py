"""Among users with entirely equal keys (same priority, same request time, same flag), the victim is
the one that was granted first: Python's max() returns the first of several maxima, and `users` is
in the order of the grants.

resources/resource.py:280, resources/resource.py:215
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PreemptiveResource(env, 2)


def user(name, at, priority):
    yield env.timeout(at)
    try:
        with res.request(priority=priority) as req:
            yield req
            log(name, "granted")
            yield env.timeout(20)
    except simpy.Interrupt:
        log(name, "preempted")


for name, at, priority in (("first", 0, 5), ("second", 0, 5), ("high", 1, 0)):
    log.name(env.process(user(name, at, priority)), name)
log.run()

log.show()
