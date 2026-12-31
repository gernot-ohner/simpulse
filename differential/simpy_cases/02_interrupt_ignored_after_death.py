"""If the victim ends while it handles the first of two interrupts, the second is still processed as an
event and then ignored, without an error.

events.py:304-305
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
    except simpy.Interrupt as interrupt:
        log("victim", "interrupted", interrupt.cause)


def boss():
    yield env.timeout(1)
    v.interrupt("first")
    v.interrupt("second")


v = env.process(victim())
env.process(boss())
log.run()

log.show()
