"""A put of more than the capacity is accepted without an error, can never be met, and blocks every put
behind it for ever.

resources/container.py:30-35 (only `amount <= 0` is refused), resources/container.py:113
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
tank = simpy.Container(env, capacity=5)


def producer(name, amount):
    yield tank.put(amount)
    log(name, "has-put")


log.name(env.process(producer("impossible", 6)), "impossible")
log.name(env.process(producer("small", 1)), "small")
log.run()
log("main", "at-the-end", f"level={tank.level} waiting-puts={len(tank.put_queue)}")

log.show()
