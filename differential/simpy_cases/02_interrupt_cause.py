"""Interrupt.cause is the very object given to interrupt(), or None if none was given.

events.py:287, exceptions.py:33-36
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
reason = ["any", "object"]


def victim():
    for _ in range(2):
        try:
            yield env.timeout(10)
        except simpy.Interrupt as interrupt:
            log("victim", "interrupted", interrupt.cause, f"same-object={interrupt.cause is reason}")


def boss():
    yield env.timeout(1)
    v.interrupt()
    yield env.timeout(1)
    v.interrupt(reason)


v = env.process(victim())
env.process(boss())
log.run()

log.show()
