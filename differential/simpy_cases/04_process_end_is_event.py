"""When a process ends, its Process event is scheduled at the current time with normal priority, with
the return value as its value (None without one). This happens whether or not anybody waits; a
waiter is resumed when it is processed.

events.py:411-417
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def child():
    yield env.timeout(3)
    log("child", "returns")
    return 42


def parent():
    value = yield env.process(child())
    log("parent", "got", value)


def bystander():
    yield env.timeout(3)
    log("bystander", "runs")


env.process(parent())
env.process(bystander())
log.run()

log.show()
