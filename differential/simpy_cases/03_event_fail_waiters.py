"""fail(exc) schedules the event like succeed(). Every waiter gets its own copy of the exception (same
type and arguments, original as __cause__). Having a waiter is enough to defuse the event: w2 does
not handle the exception, and the run is stopped by the Process event of w2, not by `ev`.

events.py:199-202, events.py:403-410
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
ev = log.name(env.event(), "ev")
original = ValueError("e")


def waiter(name):
    try:
        yield ev
    except ValueError as error:
        same = f"same-object={error is original} cause-is-original={error.__cause__ is original}"
        log(name, "caught", error, same)
        if name == "w2":
            raise


for name in ("w1", "w2"):
    log.name(env.process(waiter(name)), name)
ev.fail(original)
log.run()
log("main", "ev", f"defused={ev.defused}")

log.show()
