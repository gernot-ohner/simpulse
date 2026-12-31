"""Only the head of the queue is tried. A preempting request that is queued behind a better one with
preempt=False does not preempt, although the user has a worse priority than it; a request better
than both becomes the head and does.

resources/base.py:230-240, resources/resource.py:275-291
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PreemptiveResource(env, 1)


def user(name, at, priority, preempt):
    yield env.timeout(at)
    try:
        with res.request(priority=priority, preempt=preempt) as req:
            log(name, "requested", f"triggered={req.triggered}")
            yield req
            log(name, "granted")
            yield env.timeout(10)
    except simpy.Interrupt:
        log(name, "preempted")


plan = (("low", 0, 9, True), ("polite", 1, 1, False), ("pushy", 2, 5, True), ("best", 3, 0, True))
for name, *rest in plan:
    log.name(env.process(user(name, *rest)), name)
log.run()

log.show()
