"""trigger() does not check whether the event was triggered before. It overwrites the value and puts
the event on the schedule a second time; the waiter gets the later value, and the second processing
breaks the run with a TypeError. (Accidental; succeed() and fail() refuse.)

events.py:167-169, core.py:195-197 (callbacks is None the second time)
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
source, ev = log.name(env.event(), "source"), log.name(env.event(), "ev")


def waiter():
    log("waiter", "got", (yield ev))


env.process(waiter())
source.succeed("new")
ev.succeed("old")
ev.trigger(source)
log.run()

log.show()
