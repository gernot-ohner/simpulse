"""The Release of a request that holds nothing frees nothing, but it triggers the queue like any other.
Here the second release by `leaver` at 4.0 makes the queued `pushy` preempt `low`. Every Release
event counts, including the ones that `with` makes for victims and for cancelled requests.

resources/resource.py:219-224, resources/base.py:105, resources/base.py:239-240
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PreemptiveResource(env, 2)


def leaver():
    req = res.request(priority=5)
    yield req
    for pause in (3, 1):
        yield env.timeout(pause)
        log("leaver", "releases", f"holds-a-unit={req in res.users}")
        res.release(req)


def user(name, at, priority, preempt):
    yield env.timeout(at)
    try:
        with res.request(priority=priority, preempt=preempt) as req:
            yield req
            log(name, "granted")
            yield env.timeout(20)
    except simpy.Interrupt:
        log(name, "preempted")


env.process(leaver())
for name, *rest in (("low", 0, 5, True), ("polite", 1, 0, False), ("pushy", 2, 1, True)):
    log.name(env.process(user(name, *rest)), name)
log.run()

log.show()
