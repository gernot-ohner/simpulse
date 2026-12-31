"""A condition without operands, AnyOf as well as AllOf, is triggered on construction with an empty
value. Waiting for it costs one event.

events.py:530-533
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def p():
    result = yield log.name(env.any_of([]), "any")
    log("p", "resumed", result)
    result = yield log.name(env.all_of([]), "all")
    log("p", "resumed", result)


env.process(p())
log.run()

log.show()
