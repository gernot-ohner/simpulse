"""The same tie as in 01_leave_renege_tie_grant_unseen, inside `with`. Leaving the block cancels
(without effect) and then releases, so the unit that was granted unseen goes back and c gets it.

resources/resource.py:91-95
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
    with res.request() as req:
        patience = log.name(env.timeout(4), "patience")
        result = yield log.name(req | patience, "b")
        log("b", "resumed", f"in-result={req in result} triggered={req.triggered}")
    log("b", "left", f"count={res.count}")


def c():
    yield env.timeout(2)
    with res.request() as req:
        yield req
        log("c", "granted")


for process in (a, b, c):
    env.process(process())
log.run()

log.show()
