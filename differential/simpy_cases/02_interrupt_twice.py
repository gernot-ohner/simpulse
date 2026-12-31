"""Two interrupts at one instant are two events, delivered in the order of the calls. The second is
thrown at whatever the victim waits for after it has handled the first.

events.py:298, events.py:309-311
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def victim():
    for _ in range(3):
        try:
            yield env.timeout(10)
            log("victim", "timeout-ended")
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
