"""An operand that fails after AnyOf has fired is nobody's concern any more: it is not defused and
stops the run.

events.py:585-587 (callback removed), core.py:206
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def child():
    yield env.timeout(3)
    raise ValueError("late")


def p():
    result = yield log.name(env.process(child()) | log.name(env.timeout(1), "t"), "child|t")
    log("p", "resumed", result)


env.process(p())
log.run()

log.show()
