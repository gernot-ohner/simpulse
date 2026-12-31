"""run(until=event) returns the event's value while the event is being processed: waiters that were
there before run() was called have been resumed, later ones have not. The event goes back on the
schedule with priority -1, and the next run() begins by resuming the rest.

core.py:250, core.py:199-204, core.py:255-256
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
ev = log.name(env.event(), "ev")


def waiter(name, at):
    yield env.timeout(at)
    value = yield ev
    log(name, "got", value)


def trigger():
    yield env.timeout(3)
    ev.succeed("v")


log.name(env.process(waiter("early", 0)), "early")
log.name(env.process(waiter("late", 2)), "late")
env.process(trigger())
log.run(until=1)
log.run(until=ev)
log("main", "between-runs", f"processed={ev.processed}")
log.run()

log.show()
