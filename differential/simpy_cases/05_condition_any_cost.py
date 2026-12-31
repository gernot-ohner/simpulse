"""`a | b` costs one event more than waiting for `a` alone. When `a` is processed, the condition is
triggered and scheduled at the current time with normal priority; its waiter is resumed when that
event is processed. A process that waits for `a` directly is therefore resumed earlier.

events.py:548 (callback on the operands), events.py:603-606, events.py:183
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
a, b = log.name(env.timeout(1), "a"), log.name(env.timeout(2), "b")


def either():
    result = yield log.name(a | b, "a|b")
    log("either", "resumed", result)


def direct():
    yield a
    log("direct", "resumed")


env.process(either())
env.process(direct())
log.run()

log.show()
