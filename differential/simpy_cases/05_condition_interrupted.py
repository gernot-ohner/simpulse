"""Interrupting a process that waits for a condition detaches the process, not the condition: it still
fires when its operand is processed and costs its event, but wakes nobody.

events.py:309
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def p():
    try:
        yield log.name(log.name(env.timeout(3), "a") | env.event(), "a|b")
    except simpy.Interrupt:
        log("p", "interrupted")


def boss():
    yield env.timeout(1)
    victim.interrupt()


victim = env.process(p())
env.process(boss())
log.run()

log.show()
