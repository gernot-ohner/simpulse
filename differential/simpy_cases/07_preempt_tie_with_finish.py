"""The victim's work ends at the instant of the preemption, but its timeout has the larger eid: it is
preempted, although it had nothing left to do. Had its timeout come first, it would have released
the unit and nobody would have been interrupted.

events.py:298, core.py:172
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PreemptiveResource(env, 1)


def high():
    yield env.timeout(5)
    with res.request(priority=0) as req:
        yield req
        log("high", "granted")


def low():
    try:
        with res.request(priority=5) as req:
            yield req
            yield env.timeout(5)
            log("low", "finished")
    except simpy.Interrupt:
        log("low", "preempted")


env.process(high())
env.process(low())
log.run()

log.show()
