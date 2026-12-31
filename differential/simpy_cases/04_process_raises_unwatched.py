"""If nobody waits for a process that raises, the run stops when its Process event is processed. Normal
events scheduled before it at the same instant still run.

events.py:421-426, core.py:206-212
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def child():
    yield env.timeout(1)
    raise ValueError("e")


def bystander():
    yield env.timeout(1)
    log("bystander", "runs")


env.process(child())
env.process(bystander())
log.run()

log.show()
