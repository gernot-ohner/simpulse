"""active_process is the process whose code is running, and None outside processes: before and after a
step, and in event callbacks. Creating or triggering something does not change it, since the
others run later. Requests take their `proc`, and preemption its `by`, from it.

core.py:122-124, events.py:393 and 448, resources/base.py:51
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
ev = env.event()
res = simpy.Resource(env, 1)


def child():
    log("child", "active", env.active_process)
    yield env.timeout(0)


def parent():
    env.process(child())
    ev.succeed()
    log("parent", "active", env.active_process)
    log("parent", "request-proc", res.request().proc)
    yield ev


ev.callbacks.append(lambda _: log("callback", "active", env.active_process))
env.process(parent())
log("main", "active", env.active_process)
log.run()
log("main", "active", env.active_process)
log("main", "request-proc", res.request().proc)

log.show()
