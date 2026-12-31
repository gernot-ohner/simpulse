"""The victim is interrupted wherever it waits. Here it holds a unit of `res` and waits for `other`; it
loses `res`, and its request for `other` stays in that queue until it is cancelled.

resources/resource.py:283, events.py:309
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res, other = simpy.PreemptiveResource(env, 1), simpy.Resource(env, 1)


def victim():
    other.request()
    first = res.request(priority=5)
    yield first
    second = other.request()
    try:
        yield second
    except simpy.Interrupt as interrupt:
        log("victim", "preempted", f"lost-res={interrupt.cause.resource is res}")
        log("victim", "sees", f"other-queue={len(other.queue)}")
        second.cancel()
        log("victim", "cancelled", f"other-queue={len(other.queue)}")


def high():
    yield env.timeout(1)
    yield res.request(priority=0)
    log("high", "granted")


env.process(victim())
env.process(high())
log.run()

log.show()
