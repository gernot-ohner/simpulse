"""An operand that is triggered but not yet processed when the condition is processed is not in the
value: `b in result` is False and `result[b]` raises KeyError, although `b.triggered` is True.

events.py:566 (`event.callbacks is None`), events.py:459-466
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
a, b = log.name(env.timeout(1), "a"), log.name(env.event(), "b")


def p():
    result = yield log.name(a | b, "a|b")
    log("p", "resumed", result, f"b-in-result={b in result} b-triggered={b.triggered}")
    try:
        result[b]
    except KeyError:
        log("p", "looking-up-b-raises", "KeyError")


def q():
    yield a
    b.succeed()
    log("q", "triggers-b")


env.process(p())
env.process(q())
log.run()

log.show()
