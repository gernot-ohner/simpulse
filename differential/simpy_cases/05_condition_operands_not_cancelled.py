"""When AnyOf fires, the other operands go on as if nothing had happened: the longer timeout stays on
the schedule and moves the clock, and the request stays in the queue and is granted to nobody.

events.py:576-589 (only the condition's own callbacks are removed)
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.Resource(env, 1)


def holder():
    with res.request() as req:
        yield req
        yield env.timeout(5)


def p():
    short, long = log.name(env.timeout(1), "short"), log.name(env.timeout(9), "long")
    result = yield log.name(env.any_of([short, long, res.request()]), "any")
    log("p", "resumed", result, f"queue={len(res.queue)}")


env.process(holder())
env.process(p())
log.run()
log("main", "at-the-end", f"count={res.count}")

log.show()
