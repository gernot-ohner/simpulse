"""A process interrupted before it has started is started first: its Initialize event is urgent too and
has the smaller eid. The interrupt is then thrown at its first yield.

events.py:267-271, events.py:298
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def victim():
    log("victim", "starts")
    try:
        yield env.timeout(10)
    except simpy.Interrupt:
        log("victim", "interrupted")


v = env.process(victim())
v.interrupt()
log.run()

log.show()
