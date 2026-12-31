"""If the event of run(until=event) fails, run() raises the original exception, even if a waiter has
handled it. The event is not put back on the schedule, so waiters that came after run() was
called are never resumed.

core.py:84-87, core.py:199 (only StopSimulation is caught)
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
ev, original = log.name(env.event(), "ev"), ValueError("e")


def waiter(name, at):
    yield env.timeout(at)
    try:
        yield ev
    except ValueError as error:
        log(name, "caught", error)


def trigger():
    yield env.timeout(3)
    ev.fail(original)


log.name(env.process(waiter("early", 0)), "early")
late = log.name(env.process(waiter("late", 2)), "late")
env.process(trigger())
log.run(until=1)
try:
    env.run(until=ev)
except ValueError as error:
    log("main", "run-raised", f"same-object={error is original}")
log.run()
log("main", "at-the-end", f"late-alive={late.is_alive}")

log.show()
