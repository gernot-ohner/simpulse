"""PriorityResource never preempts, but it does not ignore the `preempt` flag (its docstring says so):
the flag is the third part of the sort key. Of two requests with the same priority and the same
time, one with preempt=True goes first even if it was made later; an earlier time beats the flag.

resources/resource.py:135 (key), resources/resource.py:130 (docstring)
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PriorityResource(env, 1)


def user(name, at, preempt):
    yield env.timeout(at)
    with res.request(priority=5, preempt=preempt) as req:
        yield req
        log(name, "granted", f"requested-at={at} preempt={preempt}")
        yield env.timeout(5)


for name, at, preempt in (("a", 0, True), ("b", 1, False), ("c", 1, True), ("d", 2, True)):
    log.name(env.process(user(name, at, preempt)), name)
log.run()

log.show()
