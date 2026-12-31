"""A put into a full store waits with its item outside. A get frees the place during its call, but the
waiting put is looked at only when the StoreGet event is processed; the item enters then, and the
put event follows.

resources/store.py:104-108, resources/base.py:105
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
store = simpy.Store(env, capacity=1)


def producer():
    for item in ("x", "y"):
        yield store.put(item)
        log("producer", "has-put", item)


def consumer():
    yield env.timeout(1)
    get = store.get()
    log("consumer", "asks", f"items={len(store.items)} waiting-puts={len(store.put_queue)}")
    item = yield get
    log("consumer", "got", item, f"items={len(store.items)} waiting-puts={len(store.put_queue)}")


env.process(producer())
env.process(consumer())
log.run()

log.show()
