"""The value of a nested condition is flat: it holds the leaves that have been processed, in the order
in which they are written, and never an inner condition. It includes leaves of an inner condition
that was not met: here `a`, though `a & b` has not happened.

events.py:559-567
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
a = log.name(env.timeout(1, "A"), "a")
b = log.name(env.timeout(9, "B"), "b")
c = log.name(env.timeout(2, "C"), "c")


def p():
    inner = log.name(a & b, "a&b")
    result = yield log.name(inner | c, "(a&b)|c")
    log("p", "resumed", result, f"inner-in-result={inner in result} inner-triggered={inner.triggered}")


env.process(p())
log.run()

log.show()
