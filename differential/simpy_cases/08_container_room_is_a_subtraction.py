"""A put fits if `capacity - level >= amount`. In floating point this is not the same as
`level + amount <= capacity`: with 0.9 in a container of 1.0, a put of 0.1 waits, although
0.9 + 0.1 == 1.0.

resources/container.py:113
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
tank = simpy.Container(env, capacity=1.0, init=0.9)
put = log.name(tank.put(0.1), "put")
log("main", "put", f"triggered={put.triggered}")
log("main", "room", tank.capacity - tank.level)
log("main", "sum", tank.level + 0.1)
log.run()

log.show()
