"""A request that was granted, but whose grant event has not been processed, can be preempted. The
victim gets the interrupt at `yield req` and never sees its grant; the grant event is still
processed and wakes nobody. A second preemption at the same instant works the same way.

resources/resource.py:280-289, events.py:298 (urgent), events.py:309
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PreemptiveResource(env, 1)


def user(name, priority):
    try:
        with res.request(priority=priority) as req:
            yield req
            log(name, "granted")
    except simpy.Interrupt as interrupt:
        log(name, "preempted", f"since={interrupt.cause.usage_since} by", interrupt.cause.by)


for name, priority in (("low", 9), ("middle", 5), ("high", 0)):
    log.name(env.process(user(name, priority)), name)
log.run()

log.show()
