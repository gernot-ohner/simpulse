"""The value of a condition is built when the condition is processed, not when it is triggered. Of two
timeouts that end at the same instant, the first triggers the condition, but the second is processed
before the condition is, so the value holds both.

events.py:553 and 569-574, events.py:566
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def p():
    a, b = log.name(env.timeout(1), "a"), log.name(env.timeout(1), "b")
    result = yield log.name(a | b, "a|b")
    log("p", "resumed", result)


env.process(p())
log.run()

log.show()
