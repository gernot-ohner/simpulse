"""A request triggers the head of the queue, whoever that is. A worse newcomer that comes between a
release and the processing of its Release event causes the waiting request to be granted, during the
newcomer's call and before the Release event is processed; the Release event then grants nothing.

resources/base.py:230-240, resources/base.py:55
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


for name, pauses, priority in (("a", (0,), 0), ("waiting", (1,), 1), ("newcomer", (4, 1), 5)):
    log.name(env.process(user(name, pauses, priority)), name)
log.run()

log.show()
