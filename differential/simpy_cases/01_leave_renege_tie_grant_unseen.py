"""Patience ends at the instant at which the unit is released. The condition is triggered by the
timeout; before it is processed, the Release event grants the request. The process is told only of
the timeout (`req in result` is False) although the request is triggered, so cancel() does nothing
and the unit is lost unless the process looks at `req.triggered` or releases the request.

events.py:566 (only processed operands are in the value), resources/base.py:80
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
    yield env.timeout(1)
    req = res.request()
    patience = log.name(env.timeout(4), "patience")
    result = yield log.name(req | patience, "b")
    log("b", "resumed", result, f"in-result={req in result} triggered={req.triggered}")
    req.cancel()
    log("b", "cancelled", f"count={res.count}")


env.process(a())
env.process(b())
log.run()
log("main", "at-the-end", f"count={res.count}")

log.show()
