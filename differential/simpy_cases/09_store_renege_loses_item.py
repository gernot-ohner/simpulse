"""A get with a time limit can lose an item. The limit triggers the condition; before the condition is
processed, the StorePut event serves the get. The process sees only the limit in the result, `with`
does not undo a triggered get, and the item is in no store any more, only in `get.value`.

events.py:566, resources/base.py:117 and 131, resources/store.py:112
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
store = simpy.Store(env)


def producer():
    yield env.timeout(5)
    store.put("x")


def consumer():
    yield env.timeout(1)
    with store.get() as get:
        result = yield log.name(get | log.name(env.timeout(4), "limit"), "get|limit")
        log("consumer", "resumed", result, f"in-result={get in result} triggered={get.triggered}")
    log("consumer", "left", f"items={len(store.items)} lost={get.value}")


env.process(producer())
env.process(consumer())
log.run()

log.show()
