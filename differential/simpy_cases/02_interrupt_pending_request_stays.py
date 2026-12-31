"""An interrupt does not withdraw the request the victim waits for. If the victim does not cancel it,
the request is granted later to nobody and the unit is lost: c waits for ever.

events.py:309 (only the callback is removed)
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


def victim():
    try:
        yield res.request()
    except simpy.Interrupt:
        log("victim", "leaves", f"queue={len(res.queue)}")


def c():
    yield env.timeout(1)
    yield res.request()
    log("c", "granted")


def boss():
    yield env.timeout(2)
    v.interrupt()


env.process(a())
v = env.process(victim())
env.process(c())
env.process(boss())
log.run()
log("main", "at-the-end", f"count={res.count} queue={len(res.queue)}")

log.show()
