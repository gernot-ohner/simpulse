"""PriorityItem compares by its priority alone, the smaller first, so its payload need not be
orderable. The get returns the whole PriorityItem, not the payload.

resources/store.py:116-134
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
store = simpy.PriorityStore(env)
for priority, payload in ((2, {"job": "second"}), (1, {"job": "first"})):
    store.put(simpy.PriorityItem(priority, payload))


def consumer():
    for _ in range(2):
        entry = yield store.get()
        log("consumer", "got", f"priority={entry.priority}", entry.item["job"])


env.process(consumer())
log.run()

log.show()
