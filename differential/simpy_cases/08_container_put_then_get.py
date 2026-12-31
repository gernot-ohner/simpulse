"""put() changes the level and triggers itself during the call if there is room. Waiting gets are
looked at only when the ContainerPut event is processed; their events come after it. Its first
callback serves the gets, so the producer resumes with the consumer's get already triggered. The
value of a get is None, not the amount.

resources/base.py:53-55, resources/container.py:112-126
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
tank = simpy.Container(env, capacity=10)


def consumer():
    get = tank.get(4)
    log("consumer", "asks", f"triggered={get.triggered}")
    value = yield get
    log("consumer", "got", value, f"level={tank.level}")


def producer():
    yield env.timeout(1)
    put = tank.put(5)
    log("producer", "puts", f"triggered={put.triggered} level={tank.level}")
    yield put
    log("producer", "resumed", f"level={tank.level}")


env.process(consumer())
env.process(producer())
log.run()

log.show()
