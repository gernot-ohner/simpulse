"""A process whose generator is closed from outside (Python does it when it discards one) leaves its
`with` block without a release: a pending request is cancelled, but a held unit stays taken.

resources/resource.py:92-95 (`exc_type is not GeneratorExit`)
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.Resource(env, 1)


def customer():
    with res.request() as req:
        yield req
        yield env.timeout(5)


holder, waiter = customer(), customer()
log.name(env.process(holder), "holder")
log.name(env.process(waiter), "waiter")
log.run(until=2)
log("main", "before", f"count={res.count} queue={len(res.queue)}")
waiter.close()
holder.close()
log("main", "after", f"count={res.count} queue={len(res.queue)}")

log.show()
