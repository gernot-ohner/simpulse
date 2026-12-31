"""A process that yields its release is resumed inside the Release event, after the next waiter's grant
has been scheduled but before that grant is processed.

resources/base.py:105 (the trigger is the first callback), resources/base.py:106 (triggered in the call)
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PriorityResource(env, 1)


def a():
    req = res.request()
    yield req
    yield env.timeout(5)
    yield res.release(req)
    log("a", "resumed-after-release", f"count={res.count}")


def b():
    yield res.request()
    log("b", "granted")


env.process(a())
env.process(b())
log.run()

log.show()
