"""The filter chooses an item, but the store then removes the first item that is equal to it. With 1 and
1.0, which are equal, a filter for floats receives 1.0 while 1 is removed, so 1.0 is handed out
twice and 1 never. (Accidental: it is Python's `list.remove`.)

resources/store.py:201
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
store = simpy.FilterStore(env)
store.items = [1, 1.0]


def consumer():
    for _ in range(2):
        item = yield store.get(lambda item: isinstance(item, float))
        log("consumer", "got", item, "items", store.items)


env.process(consumer())
log.run()

log.show()
