"""All waiters of an event are resumed inside that one event, in the order in which they yielded it.
What the first of them schedules comes after the last of them, even if it is urgent.

events.py:435 (append), core.py:195-198
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
ev = log.name(env.event(), "ev")


def child():
    log("child", "starts")
    yield env.timeout(0)


def waiter(name):
    yield ev
    log(name, "resumed")
    if name == "w1":
        env.process(child())


for name in ("w1", "w2", "w3"):
    log.name(env.process(waiter(name)), name)
ev.succeed()
log.run()

log.show()
