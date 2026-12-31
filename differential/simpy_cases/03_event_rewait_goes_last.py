"""A process that was interrupted and yields the same event again is appended to the end of the
event's waiters: it loses its place.

events.py:309 (remove), events.py:435 (append)
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
ev = log.name(env.event(), "ev")


def waiter(name):
    try:
        yield ev
    except simpy.Interrupt:
        log(name, "interrupted")
        yield ev
    log(name, "resumed")


def boss():
    yield env.timeout(1)
    w1.interrupt()
    yield env.timeout(1)
    ev.succeed()


w1 = log.name(env.process(waiter("w1")), "w1")
w2 = log.name(env.process(waiter("w2")), "w2")
env.process(boss())
log.run()

log.show()
