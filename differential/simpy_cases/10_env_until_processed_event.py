"""run(until=event) with an event that has been processed returns its value at once and processes
nothing. If that event had failed, the exception is returned, not raised. (Accidental.)

core.py:246-248
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
good, bad = log.name(env.event(), "good"), log.name(env.event(), "bad")
good.succeed("v")
bad.fail(ValueError("e"))
bad.defused = True
log.run()
later = log.name(env.timeout(3), "later")
log.run(until=good)
log.run(until=bad)
log("main", "later", f"processed={later.processed}")

log.show()
