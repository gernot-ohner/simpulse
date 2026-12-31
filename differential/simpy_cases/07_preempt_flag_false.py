"""preempt=False means that this request does not preempt others: it waits in the queue by its
priority. It gives no protection: once it holds the unit, a better request preempts it.

resources/resource.py:278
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
            yield req
            log(name, "granted")
            yield env.timeout(5)
    except simpy.Interrupt:
        log(name, "preempted")


for name, *rest in (("low", 0, 9, True), ("polite", 1, 1, False), ("high", 7, 0, True)):
    log.name(env.process(user(name, *rest)), name)
log.run()

log.show()
