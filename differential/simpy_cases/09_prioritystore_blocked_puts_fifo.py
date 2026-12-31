"""Puts that wait for a place in a full PriorityStore are admitted in the order of the calls. Their
items' priorities do not matter until they are in the store.

resources/store.py:137 (the queues are plain lists, resources/base.py:158-164)
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
store = simpy.PriorityStore(env, capacity=1)
for item in (5, 9, 1):
    log.name(store.put(item), str(item))


def consumer():
    for _ in range(3):
        yield env.timeout(1)
        item = yield store.get()
        log("consumer", "got", item)


env.process(consumer())
log.run()

log.show()
