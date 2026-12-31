"""Process.target still names the abandoned event while the victim handles an interrupt. It changes at
the next yield and is None after the end. (The docstring says it is None during an interrupt.)

events.py:359-366 (docstring), events.py:447 (the only assignment after the start)
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def victim():
    first = log.name(env.timeout(10), "first")
    try:
        yield first
    except simpy.Interrupt:
        log("victim", "handling", "target", v.target)
        yield log.name(env.timeout(1), "second")


def boss():
    yield env.timeout(1)
    v.interrupt()
    yield env.timeout(0)
    log("boss", "sees", "target", v.target)
    yield v
    log("boss", "sees", "target", v.target)


v = env.process(victim())
env.process(boss())
log.run()

log.show()
