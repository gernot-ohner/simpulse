"""Items leave a Store in the order in which they entered it. put() adds the item during the call, a
get takes it during the trigger, and the item is the value of the get event.

resources/store.py:104-113
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
store = simpy.Store(env)


def producer():
    for item in ("x", "y"):
        store.put(item)
        log("producer", "puts", item, f"items={len(store.items)}")
    yield env.timeout(0)


def consumer():
    for _ in range(2):
        get = store.get()
        log("consumer", "asks", f"triggered={get.triggered} items={len(store.items)}")
        item = yield get
        log("consumer", "got", item)


env.process(producer())
env.process(consumer())
log.run()

log.show()
