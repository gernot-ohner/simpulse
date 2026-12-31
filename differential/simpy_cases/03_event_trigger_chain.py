"""`first.callbacks.append(second.trigger)` chains events: while `first` is processed, `second` takes
over its outcome and value and is scheduled as one more normal event. A failure is copied, but the
source is not defused, so it still stops the run by itself.

events.py:159-169, core.py:206
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
events = [log.name(env.event(), name) for name in ("ok-1", "ok-2", "bad-1", "bad-2")]
ok1, ok2, bad1, bad2 = events
ok1.callbacks.append(ok2.trigger)
bad1.callbacks.append(bad2.trigger)


def waiter():
    log("waiter", "got", (yield ok2))
    try:
        yield bad2
    except ValueError as error:
        log("waiter", "caught", error)


env.process(waiter())
ok1.succeed("v")
log.run()
bad1.fail(ValueError("e"))
log.run()
log.run()

log.show()
