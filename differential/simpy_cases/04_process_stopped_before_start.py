"""SimPy has no call that ends another process. Two things come near it. Closing the generator of a
process that has not started: the start event is processed, nothing of the generator runs, and the
process is over at that moment, with the value None. An interrupt before the start does not
prevent the start, because the start is the older of two urgent events.

events.py:255-262 (Initialize), events.py:346-351, 361-371 (_resume)
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def p(name):
    log(name, "started")
    try:
        yield env.timeout(1)
        log(name, "resumed")
    except simpy.Interrupt:
        log(name, "interrupted")


def waiter(process):
    value = yield process
    log("waiter", "resumed", f"value={value}")


closed = p("closed")
env.process(waiter(env.process(closed)))
closed.close()
env.process(p("hit")).interrupt()
log.run()

log.show()
