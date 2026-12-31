"""Yielding an event that is triggered but not processed waits until it is processed. A timeout is
triggered from its creation, so `triggered` does not mean that its time has come.

events.py:432-436, events.py:242-245
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
ev = log.name(env.event(), "ev")


def a():
    ev.succeed("v")
    log("a", "ev", f"triggered={ev.triggered} processed={ev.processed}")
    value = yield ev
    log("a", "got", value)
    t = env.timeout(3, value="late")
    log("a", "timeout", f"triggered={t.triggered} processed={t.processed}")
    value = yield t
    log("a", "got", value)


def b():
    log("b", "runs-in-between")
    yield env.timeout(0)


env.process(a())
env.process(b())
log.run()

log.show()
