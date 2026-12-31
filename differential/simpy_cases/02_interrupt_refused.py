"""interrupt() raises RuntimeError in the caller, and schedules nothing, if the target has ended or is
the running process itself. A process has ended as soon as its generator returned, even while its
own Process event still waits to be processed.

events.py:291-295
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def victim():
    yield env.timeout(5)
    log("victim", "ends")


def boss():
    yield env.timeout(5)
    for target in (v, env.active_process):
        try:
            target.interrupt()
        except RuntimeError as error:
            log("boss", "refused", error)


v = env.process(victim())
env.process(boss())
log.run()

log.show()
