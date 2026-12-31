"""A request preempts only if the victim's key is strictly greater than its own. A later request of the
same priority has the greater key because of its time, so it waits.

resources/resource.py:281
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.PreemptiveResource(env, 1)


def user(name, at):
    yield env.timeout(at)
    with res.request(priority=5) as req:
        yield req
        log(name, "granted")
        yield env.timeout(5)


for name, at in (("early", 0), ("late", 1)):
    log.name(env.process(user(name, at)), name)
log.run()

log.show()
