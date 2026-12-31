"""release() of a request that is still waiting does not take it out of the queue. The request is
granted later, to nobody, and the unit is lost: c waits for ever. Only cancel() leaves the queue.

resources/resource.py:219-224 (only `users` is searched), resources/base.py:81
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
        yield env.timeout(5)


def b():
    req = res.request()
    yield env.timeout(2)
    yield res.release(req)
    log("b", "released-a-pending-request", f"queue={len(res.queue)}")


def c():
    yield env.timeout(1)
    yield res.request()
    log("c", "granted")


for process in (a, b, c):
    env.process(process())
log.run()
log("main", "at-the-end", f"count={res.count} queue={len(res.queue)}")

log.show()
