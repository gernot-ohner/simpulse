"""An operand given twice is counted twice when it is processed, so `ev & ev` is met by one event, and
the value lists the operand twice.

events.py:544-548 (one callback per mention), events.py:563-567
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
ev = log.name(env.timeout(1, "v"), "ev")


def p():
    result = yield log.name(ev & ev, "ev&ev")
    log("p", "resumed", result, f"entries={len(result.events)}")


env.process(p())
log.run()

log.show()
