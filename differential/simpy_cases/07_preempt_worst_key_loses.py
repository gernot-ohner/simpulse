"""The victim is the user with the greatest key (priority, request time, not preempt): the worst
priority, and among equals the latest request.

resources/resource.py:280, resources/resource.py:135
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PreemptiveResource(env, 3)


def user(name, at, priority):
    yield env.timeout(at)
    try:
        with res.request(priority=priority) as req:
            yield req
            log(name, "granted")
            yield env.timeout(20)
    except simpy.Interrupt:
        log(name, "preempted")


for name, at, priority in (("p9-early", 0, 9), ("p9-late", 1, 9), ("p5", 2, 5), ("high", 3, 0)):
    log.name(env.process(user(name, at, priority)), name)
log.run()

log.show()
