"""Cancelling a request that has not been granted takes it out of the queue at once. It schedules no
event, does not trigger the request, and grants nothing to anybody else.

resources/base.py:80-81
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
    req.cancel()
    log("b", "cancelled", f"queue={len(res.queue)} triggered={req.triggered}")


def c():
    with res.request() as req:
        yield req
        log("c", "granted")


for process in (a, b, c):
    env.process(process())
log.run()

log.show()
