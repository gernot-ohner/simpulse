"""succeed(value) schedules the event at the current time with normal priority and returns; the caller
goes on. The waiter is resumed when the event is processed, after normal events that were scheduled
earlier for the same instant, and receives the value.

events.py:181-184, core.py:172
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
ev = log.name(env.event(), "ev")


def waiter():
    value = yield ev
    log("waiter", "got", value)


def trigger():
    yield env.timeout(5)
    ev.succeed("v")
    log("trigger", "goes-on")


def bystander():
    yield env.timeout(5)
    log("bystander", "runs")


for process in (waiter, trigger, bystander):
    env.process(process())
log.run()

log.show()
