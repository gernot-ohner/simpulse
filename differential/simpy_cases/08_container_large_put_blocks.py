"""Puts are served in the order of the calls too: a put that does not fit blocks smaller puts behind it
that would fit. Waiting puts are looked at when a ContainerGet event is processed.

resources/container.py:112-118, resources/base.py:231-240, resources/base.py:105
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
tank = simpy.Container(env, capacity=5, init=5)


def producer(name, amount):
    yield tank.put(amount)
    log(name, "has-put", f"amount={amount} level={tank.level}")


def consumer():
    for _ in range(3):
        yield env.timeout(1)
        yield tank.get(1)
        log("consumer", "got-1", f"level={tank.level} waiting-puts={len(tank.put_queue)}")


log.name(env.process(producer("big", 2)), "big")
log.name(env.process(producer("small", 1)), "small")
env.process(consumer())
log.run()

log.show()
