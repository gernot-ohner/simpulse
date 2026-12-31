"""A failed event that nobody waits for stops the run when it is processed, not when fail() is called.
The rest of the schedule is intact: a second run() goes on from there.

core.py:206-212, events.py:201
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
ev = log.name(env.event(), "ev")


def a():
    yield env.timeout(1)
    ev.fail(ValueError("e"))
    log("a", "goes-on")
    yield env.timeout(1)
    log("a", "ends")


env.process(a())
log.run()
log.run()

log.show()
