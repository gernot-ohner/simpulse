"""Gets are served strictly in the order of the calls. A get that cannot be met stops the scan, so a
smaller get behind it waits although the level would be enough for it.

resources/container.py:120-126 (returns None), resources/base.py:271-280
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
tank = simpy.Container(env, capacity=10, init=3)


def consumer(name, amount):
    yield tank.get(amount)
    log(name, "got", f"amount={amount} level={tank.level}")


def producer():
    for _ in range(2):
        yield env.timeout(1)
        yield tank.put(1)
        log("producer", "has-put-1", f"level={tank.level} waiting={len(tank.get_queue)}")


log.name(env.process(consumer("big", 5)), "big")
log.name(env.process(consumer("small", 1)), "small")
env.process(producer())
log.run()

log.show()
