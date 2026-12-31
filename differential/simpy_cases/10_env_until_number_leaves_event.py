"""After run(until=2) has stopped, its stop event is back on the schedule at 2.0 with priority -1, so
peek() is 2.0. The next run() processes it before anything else, before urgent events too.

core.py:199-204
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
        log("victim", "interrupted")


v = env.process(victim())
log.run(until=2)
log("main", "peek", env.peek())
v.interrupt()
log.run()

log.show()
