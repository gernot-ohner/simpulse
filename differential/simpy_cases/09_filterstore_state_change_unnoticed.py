"""Filters are evaluated only during a trigger. If a filter depends on something else that changes, a
waiting get is not served until the next get() call or the next processed put.

resources/base.py:102-106 and 54
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
store = simpy.FilterStore(env)
store.items = ["x"]
open_now = []


def consumer():
    item = yield store.get(lambda item: bool(open_now))
    log("consumer", "got", item)


def boss():
    yield env.timeout(1)
    open_now.append(True)
    log("boss", "opens")
    yield env.timeout(2)
    store.put("y")
    log("boss", "puts")


env.process(consumer())
env.process(boss())
log.run()

log.show()
