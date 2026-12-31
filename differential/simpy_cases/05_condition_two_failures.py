"""If two operands fail at one instant, only the first is defused. The second is processed while the
condition is already triggered and stops the run, although the waiter would handle the failure.

events.py:594-595 (returns before it defuses), core.py:206
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
one, two = log.name(env.event(), "one"), log.name(env.event(), "two")


def p():
    try:
        yield log.name(one & two, "one&two")
    except ValueError as error:
        log("p", "caught", error)


env.process(p())
one.fail(ValueError("1"))
two.fail(ValueError("2"))
log.run()
log.run()

log.show()
