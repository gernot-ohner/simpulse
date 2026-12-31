"""Amounts must be greater than 0; the capacity must be greater than 0 and `init` between 0 and the
capacity. Otherwise the call raises ValueError and nothing is queued. Resource and Store refuse a
capacity that is not greater than 0 in the same way.

resources/container.py:30, 47 and 78-83, resources/store.py:80, resources/resource.py:181
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
tank = simpy.Container(env, capacity=5)
attempts = {
    "put-zero": lambda: tank.put(0),
    "get-negative": lambda: tank.get(-1),
    "container-capacity-zero": lambda: simpy.Container(env, capacity=0),
    "container-init-negative": lambda: simpy.Container(env, init=-1),
    "container-init-above-capacity": lambda: simpy.Container(env, capacity=1, init=2),
    "store-capacity-zero": lambda: simpy.Store(env, capacity=0),
    "resource-capacity-zero": lambda: simpy.Resource(env, capacity=0),
}
for what, attempt in attempts.items():
    try:
        attempt()
    except ValueError:
        log("main", what, "ValueError")
log("main", "queues", f"puts={len(tank.put_queue)} gets={len(tank.get_queue)}")
log.run()

log.show()
