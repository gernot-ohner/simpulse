"""A preempted request is gone: it is not put back into the queue. A victim that wants to go on makes a
new request, which carries the current time, so it queues behind an equal one that already waits.

resources/resource.py:282, resources/resource.py:132
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PreemptiveResource(env, 1)


def user(name, at, priority, hold):
    yield env.timeout(at)
    done = False
    while not done:
        try:
            with res.request(priority=priority) as req:
                yield req
                log(name, "granted")
                yield env.timeout(hold)
                done = True
        except simpy.Interrupt:
            log(name, "preempted", f"queue={len(res.queue)}")


for name, *rest in (("victim", 0, 5, 6), ("waiter", 1, 5, 1), ("high", 2, 0, 1)):
    log.name(env.process(user(name, *rest)), name)
log.run()

log.show()
