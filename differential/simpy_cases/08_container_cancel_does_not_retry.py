"""Cancelling the get at the head of the queue does not start a scan. A smaller get behind it, which the
level could serve now, goes on waiting until the next get() call or the next processed put.

resources/base.py:131-132 (only removes), resources/base.py:106
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
tank = simpy.Container(env, init=3)


def big():
    get = tank.get(5)
    yield env.timeout(1)
    get.cancel()
    log("big", "cancelled", f"level={tank.level} waiting={len(tank.get_queue)}")


def small():
    yield tank.get(1)
    log("small", "got")


def later():
    yield env.timeout(4)
    yield tank.get(1)
    log("later", "got")


for process in (big, small, later):
    env.process(process())
log.run()

log.show()
