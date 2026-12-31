"""A process that is interrupted while it waits for a timeout is only taken off the timeout's callback
list. The timeout stays on the schedule, is processed at its time without waking anybody, and moves
the clock: the run ends at 10.0 although the last process ended at 2.0.

events.py:309 (callback removed), events.py:245 (scheduled on creation), core.py:189 (clock moves)
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def victim():
    try:
        yield env.timeout(10)
    except simpy.Interrupt:
        log("victim", "leaves")


def boss():
    yield env.timeout(2)
    v.interrupt()


v = env.process(victim())
env.process(boss())
log.run()

log.show()
