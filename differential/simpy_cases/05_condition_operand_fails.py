"""A condition fails as soon as one operand fails, AllOf without waiting for the others. The operand is
defused, the condition is scheduled as a failed event, and its waiter gets the exception.

events.py:599-602
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def p():
    bad, good = log.name(env.event(), "bad"), log.name(env.timeout(5), "good")
    bad.fail(ValueError("e"))
    try:
        yield log.name(good & bad, "good&bad")
    except ValueError as error:
        log("p", "caught", error)


env.process(p())
log.run()

log.show()
