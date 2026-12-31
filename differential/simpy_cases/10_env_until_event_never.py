"""If the schedule runs empty before the event of run(until=event) is triggered, run() raises
RuntimeError. Without `until`, an empty schedule simply ends the run.

core.py:257-264
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
ev = log.name(env.event(), "ev")


def a():
    yield env.timeout(2)


env.process(a())
log.run(until=ev)
log.run()

log.show()
