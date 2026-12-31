"""Interrupter and victim wait for the same time, and the victim's timeout has the smaller eid. The
victim has already moved on when interrupt() is called, so the interrupt hits its next wait.

events.py:309 (the target is looked up when the interruption is processed), core.py:189
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def victim():
    yield env.timeout(5)
    log("victim", "timeout-ended")
    try:
        yield env.timeout(3)
    except simpy.Interrupt:
        log("victim", "interrupted-in-next-wait")


def boss():
    yield env.timeout(5)
    v.interrupt()


v = env.process(victim())
env.process(boss())
log.run()

log.show()
