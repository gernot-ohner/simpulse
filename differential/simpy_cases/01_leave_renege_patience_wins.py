"""Reneging with `yield req | env.timeout(patience)`: the timeout is processed, that triggers the
condition, and the process is resumed one event later. The request is still queued until the
process cancels it.

events.py:591-606 (one more event), resources/base.py:80-81
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.Resource(env, 1)


def a():
    with res.request() as req:
        yield req
        yield env.timeout(10)


def b():
    req = res.request()
    patience = log.name(env.timeout(3), "patience")
    result = yield log.name(req | patience, "b")
    log("b", "resumed", result, f"granted={req in result} queue={len(res.queue)}")
    req.cancel()
    log("b", "cancelled", f"queue={len(res.queue)}")


env.process(a())
env.process(b())
log.run()

log.show()
