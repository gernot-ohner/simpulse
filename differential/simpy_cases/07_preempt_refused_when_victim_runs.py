"""The victim is compared with the process that is running, not with the one that made the preempting
request. `low` makes a request for another purpose; that triggers the queued `pushy`, whose victim is
`low`, and so the RuntimeError comes out of the request of `low`. `pushy` stays queued. (Accidental.)

events.py:294, resources/base.py:55, resources/resource.py:282-283
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PreemptiveResource(env, 2)


def low():
    first, second = res.request(priority=5), res.request(priority=5)
    yield first & second
    yield env.timeout(3)
    res.release(first)
    yield env.timeout(1)
    try:
        res.request(priority=9)
    except RuntimeError as error:
        log("low", "own-request-raises", error, f"count={res.count} queue={len(res.queue)}")


def user(name, at, priority, preempt):
    yield env.timeout(at)
    with res.request(priority=priority, preempt=preempt) as req:
        yield req
        log(name, "granted")
        yield env.timeout(20)


env.process(low())
for name, *rest in (("polite", 1, 0, False), ("pushy", 2, 1, True)):
    log.name(env.process(user(name, *rest)), name)
log.run()
log("main", "at-the-end", f"count={res.count} queue={len(res.queue)}")

log.show()
