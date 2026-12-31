"""A process that has returned at this instant is dead at once (is_alive is False), but its event is
not processed yet. Waiting for it now suspends the waiter until that event is processed.

events.py:374-376, events.py:415-416, events.py:432-435
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def child():
    yield env.timeout(3)
    return 42


def parent():
    yield env.timeout(3)
    log("parent", "waits", f"alive={c.is_alive} processed={c.processed}")
    value = yield c
    log("parent", "got", value)


def bystander():
    yield env.timeout(3)
    log("bystander", "runs")


c = env.process(child())
env.process(parent())
env.process(bystander())
log.run()

log.show()
