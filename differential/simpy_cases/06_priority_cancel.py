"""Cancelling a waiting request only removes it from the queue. The order of the others is unchanged,
no event is scheduled and nobody is granted anything.

resources/base.py:80-81
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PriorityResource(env, 1)


def user(name, priority):
    with res.request(priority=priority) as req:
        yield req
        log(name, "granted")
        yield env.timeout(5)


def quitter():
    req = res.request(priority=1)
    yield env.timeout(2)
    req.cancel()
    log("quitter", "cancelled", f"queue-priorities={[r.priority for r in res.queue]}")


log.name(env.process(user("a", 0)), "a")
env.process(quitter())
log.name(env.process(user("b", 3)), "b")
log.name(env.process(user("c", 2)), "c")
log.run()

log.show()
