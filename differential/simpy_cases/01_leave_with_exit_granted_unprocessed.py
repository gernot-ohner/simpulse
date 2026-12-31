"""A process that leaves `with resource.request()` after the grant was scheduled but before it was
processed gives the unit back at once (count drops in the call). The grant event is still processed
and wakes nobody; the next waiter is granted when the Release event is processed, after it.

resources/base.py:80 (cancel ignored), resources/resource.py:95 and 221, resources/base.py:105
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.Resource(env, 1)


def b():
    try:
        with res.request() as req:
            yield req
            log("b", "granted")
    except simpy.Interrupt:
        log("b", "left", f"count={res.count}")


def c():
    req = res.request()
    log("c", "requests", f"count={res.count} queue={len(res.queue)}")
    holder.interrupt()
    yield req
    log("c", "granted")


holder = env.process(b())
env.process(c())
log.run()

log.show()
