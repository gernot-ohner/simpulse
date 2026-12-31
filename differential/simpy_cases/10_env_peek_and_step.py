"""peek() is the time of the next scheduled event, whether or not anybody waits for it, and infinity if
there is none. step() on an empty schedule raises EmptySchedule and leaves the clock alone.

core.py:174-180, core.py:188-191
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def victim():
    try:
        yield env.timeout(5)
    except simpy.Interrupt:
        pass


v = env.process(victim())
log("main", "peek", env.peek())
env.step()
v.interrupt()
env.step()
env.step()
log("main", "peek", env.peek(), f"alive={v.is_alive}")
env.step()
log("main", "peek", env.peek())
try:
    env.step()
except simpy.core.EmptySchedule:
    log("main", "step-raises", "EmptySchedule")

log.show()
