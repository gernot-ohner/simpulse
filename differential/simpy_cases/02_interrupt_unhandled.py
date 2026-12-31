"""A victim that does not handle the interrupt fails with it. The Interruption event itself never stops
the run (it is defused from the start); the failed Process event does, when it is processed, unless
somebody waits for the process.

events.py:289 (defused), events.py:418-427, core.py:206-212
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def victim():
    yield env.timeout(10)


def boss():
    yield env.timeout(1)
    v.interrupt("why")
    yield env.timeout(0)
    log("boss", "still-runs")


v = env.process(victim())
env.process(boss())
log.run()

log.show()
