"""Leaving `with resource.request()` before the grant cancels the request and then releases it as well.
That schedules a Release event although no unit was held; it frees nothing.

resources/resource.py:91-95 (cancel, then release), resources/resource.py:219-224 (nothing to free)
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
        log("a", "ends", f"count={res.count}")


def b():
    try:
        with res.request() as req:
            yield req
    except simpy.Interrupt:
        log("b", "left", f"queue={len(res.queue)} count={res.count}")


def boss():
    yield env.timeout(2)
    waiting.interrupt()


env.process(a())
waiting = env.process(b())
env.process(boss())
log.run()

log.show()
