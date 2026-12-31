"""If the victim cannot be interrupted, because it is the requesting process itself or has ended without
a release, request() raises RuntimeError. By then the victim's unit is already free and the new
request is already queued, so the next trigger grants the unit to that lost request. (Accidental.)

resources/base.py:53-55, resources/resource.py:282-283, events.py:291-295
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
own, left = simpy.PreemptiveResource(env, 1), simpy.PreemptiveResource(env, 1)


def careless():
    yield left.request(priority=5)


def greedy():
    yield own.request(priority=5)
    yield env.timeout(1)
    for name, res in (("own", own), ("left", left)):
        try:
            res.request(priority=0)
        except RuntimeError as error:
            log("greedy", name, error, f"count={res.count} queue={len(res.queue)}")
        third = res.request(priority=9)
        log("greedy", name, f"third-triggered={third.triggered} count={res.count} queue={len(res.queue)}")


env.process(careless())
env.process(greedy())
log.run()

log.show()
