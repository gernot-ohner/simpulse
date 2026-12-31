"""A process interrupted while it waits for another process no longer handles that one's failure. When
the child fails later, nobody defuses it and the run stops with the child's exception.

events.py:309 (callback removed), core.py:206-212
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def child():
    yield env.timeout(5)
    raise ValueError("child")


def victim():
    try:
        yield env.process(child())
    except ValueError:
        log("victim", "handles-the-failure")
    except simpy.Interrupt:
        log("victim", "interrupted")
        yield env.timeout(10)


def boss():
    yield env.timeout(1)
    v.interrupt()


v = env.process(victim())
env.process(boss())
log.run()

log.show()
