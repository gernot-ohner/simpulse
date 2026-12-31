"""Amounts of infinity and NaN are accepted. In a container without a limit, `put(inf)` and
`get(inf)` leave a level of NaN. Every comparison with it is false, so no later put or get is
served. A NaN amount is never served and blocks its queue.

resources/container.py:30, 113 and 121
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
inf, nan = float("inf"), float("nan")


def user(env, name, tank, *steps):
    for what, amount in steps:
        yield getattr(tank, what)(amount)
        log(name, what, amount, f"level={tank.level}")


poisoned = simpy.Container(env)
env.process(user(env, "a", poisoned, ("put", inf), ("get", inf), ("put", 1)))
env.process(user(env, "b", poisoned, ("get", 1)))
blocked = simpy.Container(env, init=5)
env.process(user(env, "c", blocked, ("get", nan)))
env.process(user(env, "d", blocked, ("get", 1)))
log.run()
log("main", "queues", *(f"puts={len(t.put_queue)} gets={len(t.get_queue)}" for t in (poisoned, blocked)))

log.show()
