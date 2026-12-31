"""Interrupts and process starts have the same urgent priority, so at one instant they run in the order
in which they were scheduled, and all of them before a normal event scheduled earlier.

events.py:271, events.py:298, core.py:172
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def child(name):
    log(name, "starts")
    yield env.timeout(1)


def victim():
    try:
        yield env.timeout(10)
    except simpy.Interrupt:
        log("victim", "interrupted")


def boss():
    yield env.timeout(1)
    log.name(env.timeout(0), "normal-event")
    log.name(env.process(child("c1")), "c1")
    v.interrupt()
    log.name(env.process(child("c2")), "c2")


v = env.process(victim())
env.process(boss())
log.run()

log.show()
