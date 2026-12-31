"""Environment.exit() of old versions does not exist in 4.1.2. A process ends by returning, with
`return value` as its value, or None if it runs off its end; run(until=process) returns the value.

events.py:411-415, core.py:93-264 (no such method)
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def with_value():
    yield env.timeout(1)
    return "result"


def without_value():
    yield env.timeout(1)


log("main", "env-has-exit", hasattr(env, "exit"))
log.run(until=env.process(with_value()))
log.run(until=env.process(without_value()))

log.show()
