"""A preempting request that has become the head of the queue preempts at the next trigger, whatever
causes it. Here `pushy` was blocked by `polite` until 3.0 and preempts `low` only at 4.0, when the
unrelated request `last` is made, which itself gets nothing.

resources/base.py:239-240 (one request per trigger), resources/base.py:55
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PreemptiveResource(env, 2)


def user(name, at, priority, preempt, hold):
    yield env.timeout(at)
    try:
        with res.request(priority=priority, preempt=preempt) as req:
            yield req
            log(name, "granted")
            yield env.timeout(hold)
    except simpy.Interrupt as interrupt:
        log(name, "preempted-by", interrupt.cause.by)


plan = (("leaver", 0, 5, True, 3), ("low", 0, 5, True, 20), ("polite", 1, 0, False, 20))
plan += (("pushy", 2, 1, True, 1), ("last", 4, 9, True, 1))
for name, *rest in plan:
    log.name(env.process(user(name, *rest)), name)
log.run()

log.show()
