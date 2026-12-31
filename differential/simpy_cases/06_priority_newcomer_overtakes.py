"""A release frees the unit at once, but the waiters are looked at only when the Release event is
processed. A better request made in between, at the same instant, is put at the head of the queue
and granted in its own call; the one that had waited goes on waiting.

resources/base.py:53-55, resources/base.py:105, resources/resource.py:221
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PriorityResource(env, 1)


def user(name, pauses, priority):
    for pause in pauses:
        yield env.timeout(pause)
    with res.request(priority=priority) as req:
        log(name, "requested", f"triggered={req.triggered}")
        yield req
        log(name, "granted")
        yield env.timeout(5)


for name, pauses, priority in (("a", (0,), 0), ("waiting", (1,), 5), ("newcomer", (4, 1), 1)):
    log.name(env.process(user(name, pauses, priority)), name)
log.run()

log.show()
