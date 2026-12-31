"""AllOf is triggered when its last operand is processed. The value lists the operands in the order in
which they were given, not in the order in which they happened.

events.py:608-612, events.py:563-567
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def p():
    slow = log.name(env.timeout(3, "S"), "slow")
    fast = log.name(env.timeout(1, "F"), "fast")
    result = yield log.name(env.all_of([slow, fast]), "all")
    log("p", "resumed", result)


env.process(p())
log.run()

log.show()
