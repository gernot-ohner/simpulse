"""interrupt() schedules an Interruption event at the current time with urgent priority and returns;
the interrupter goes on. The interruption is processed before every normal event of the instant, so
it reaches the victim before the timeout that the victim waits for at the same time.

events.py:298 (URGENT), events.py:300-311
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def boss():
    yield env.timeout(5)
    v.interrupt()
    log("boss", "goes-on")


def victim():
    try:
        yield env.timeout(5)
        log("victim", "timeout-ended")
    except simpy.Interrupt:
        log("victim", "interrupted")


env.process(boss())
v = env.process(victim())
log.run()

log.show()
