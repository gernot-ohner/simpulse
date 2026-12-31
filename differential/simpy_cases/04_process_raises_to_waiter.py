"""A process that raises ends too: its Process event is scheduled as failed, and the exception is
thrown into the waiting process when it is processed. A handled failure does not stop the run.

events.py:418-427, events.py:403-410
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def child():
    yield env.timeout(1)
    raise ValueError("e")


def parent():
    try:
        yield env.process(child())
    except ValueError as error:
        log("parent", "caught", error)
    yield env.timeout(1)
    log("parent", "ends")


env.process(parent())
log.run()

log.show()
