"""A get made after a put() call and before its event is processed starts a scan from the head of the
queue: the older get is served during the newcomer's call, and the newcomer gets what is left.

resources/base.py:104-106, resources/base.py:270-280
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
tank = simpy.Container(env)


def older():
    yield tank.get(1)
    log("older", "got")


def newcomer():
    yield env.timeout(1)
    tank.put(1)
    get = tank.get(1)
    log("newcomer", "asks", f"triggered={get.triggered} level={tank.level}")
    yield get
    log("newcomer", "got")


env.process(older())
env.process(newcomer())
log.run()

log.show()
