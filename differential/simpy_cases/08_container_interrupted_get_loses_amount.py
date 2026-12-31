"""A get takes the amount out during the trigger. If its process is interrupted before the event is
processed, the amount is gone: `with` only cancels, which does nothing to a triggered get, and
nothing is put back. The same holds for the item of a Store.

resources/container.py:121-123, resources/base.py:117 and 131
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
tank = simpy.Container(env, init=3)


def consumer():
    try:
        with tank.get(2) as get:
            yield get
            log("consumer", "got")
    except simpy.Interrupt:
        log("consumer", "interrupted", f"triggered={get.triggered} level={tank.level}")


def boss():
    victim.interrupt()
    yield env.timeout(0)


victim = env.process(consumer())
env.process(boss())
log.run()

log.show()
