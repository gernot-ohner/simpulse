"""An event was triggered but not yet processed when its waiter is interrupted: the interrupt wins.
The event is not undone. The victim can yield it again and gets its value when it is processed.

events.py:298, events.py:309, core.py:172
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
ev = log.name(env.event(), "ev")


def victim():
    try:
        value = yield ev
    except simpy.Interrupt:
        log("victim", "interrupted", f"ev-triggered={ev.triggered} ev-processed={ev.processed}")
        value = yield ev
    log("victim", "got", value)


def boss():
    yield env.timeout(1)
    ev.succeed("v")
    v.interrupt()


v = env.process(victim())
env.process(boss())
log.run()

log.show()
