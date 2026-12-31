"""At the same priority and the same instant, a request with preempt=True takes the unit away from one
that was made with preempt=False: the flag is part of the key. The victim is interrupted before its
grant event is processed.

resources/resource.py:135, resources/resource.py:281
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PreemptiveResource(env, 1)


def user(name, preempt):
    try:
        with res.request(priority=5, preempt=preempt) as req:
            yield req
            log(name, "granted")
            yield env.timeout(5)
    except simpy.Interrupt:
        log(name, "preempted")


for name, preempt in (("polite", False), ("pushy", True)):
    log.name(env.process(user(name, preempt)), name)
log.run()

log.show()
