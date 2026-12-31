"""run(until=5) stops before the normal events of 5.0. run(until=env.timeout(...)) that ends at 5.0
does not: a timeout is a normal event, so events of 5.0 with a smaller eid run first.

core.py:240-244 (URGENT for a number), events.py:245 (NORMAL for a timeout)
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def ticker():
    while env.now < 10:
        yield env.timeout(5)
        log("ticker", "ticks")


env.process(ticker())
log.run(until=1)
log.run(until=log.name(env.timeout(4), "until"))
log.run(until=10)

log.show()
