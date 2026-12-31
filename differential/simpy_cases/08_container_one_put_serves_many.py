"""One trigger serves every get from the head of the queue for as long as the level suffices. This
differs from Resource and Store, where one trigger serves at most one.

resources/container.py:124 (returns True), resources/base.py:279
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
tank = simpy.Container(env)


def consumer(name, amount):
    yield tank.get(amount)
    log(name, "got", f"amount={amount}")


for name, amount in (("a", 1), ("b", 2), ("c", 9)):
    log.name(env.process(consumer(name, amount)), name)


def producer():
    yield env.timeout(1)
    tank.put(4)
    log("producer", "puts-4")


env.process(producer())
log.run()

log.show()
