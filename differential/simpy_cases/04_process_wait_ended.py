"""Waiting for a process that ended earlier, so that its event has been processed, does not suspend:
the waiter goes on in the same step with the return value, and no event is scheduled.

events.py:432
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def child():
    yield env.timeout(1)
    return 42


def parent():
    yield env.timeout(3)
    log("parent", "waits", f"alive={c.is_alive} processed={c.processed}")
    value = yield c
    log("parent", "got", value)


c = env.process(child())
env.process(parent())
log.run()

log.show()
