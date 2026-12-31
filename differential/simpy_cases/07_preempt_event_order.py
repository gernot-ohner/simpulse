"""Preemption happens inside request(): the victim loses its unit, an interrupt is scheduled for it
(urgent), and the new request is granted (normal), in this order. So the victim handles the
interrupt before the winner learns of its grant. The cause names the winner's process, the time at
which the victim was granted its unit, and the resource. Leaving `with` then releases nothing.

resources/resource.py:278-291, resources/resource.py:51-63, events.py:298
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PreemptiveResource(env, 1)


def low():
    yield env.timeout(1)
    try:
        with res.request(priority=5) as req:
            yield req
            yield env.timeout(10)
    except simpy.Interrupt as interrupt:
        cause = interrupt.cause
        log("low", "preempted-by", cause.by)
        log("low", "cause", f"usage_since={cause.usage_since} same-resource={cause.resource is res}")


def high():
    yield env.timeout(3)
    with res.request(priority=0) as req:
        log("high", "requested", f"triggered={req.triggered} count={res.count}")
        yield req
        log("high", "granted")
        yield env.timeout(1)


env.process(low())
env.process(high())
log.run()

log.show()
