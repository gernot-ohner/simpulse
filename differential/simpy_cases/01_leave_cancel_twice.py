"""Cancelling a pending request a second time raises ValueError in the caller: the request is no longer
in the queue, but it is not triggered either. (Accidental: it is Python's `list.remove`.)

resources/base.py:80-81
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
res = simpy.Resource(env, 1)


def a():
    yield res.request()
    second = res.request()
    second.cancel()
    try:
        second.cancel()
    except ValueError:
        log("a", "second-cancel-raises", "ValueError")


env.process(a())
log.run()

log.show()
