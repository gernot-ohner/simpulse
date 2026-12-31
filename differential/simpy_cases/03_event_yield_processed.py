"""Yielding an event that has been processed does not suspend the process: it goes on in the same step
with the value, or with the exception, and no event is scheduled. Nothing else can run in between.

events.py:395 and 432 (the loop continues if callbacks is None), events.py:398-410
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
good, bad = log.name(env.event(), "good"), log.name(env.event(), "bad")
good.succeed("v")
bad.fail(ValueError("e"))
bad.defused = True


def a():
    yield env.timeout(1)
    log("a", "begins")
    log("a", "got", (yield good))
    try:
        yield bad
    except ValueError as error:
        log("a", "caught", error)
    log("a", "got", (yield good))


def b():
    yield env.timeout(1)
    log("b", "runs")


env.process(a())
env.process(b())
log.run()

log.show()
