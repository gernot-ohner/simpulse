"""Setting `defused` before a failed event is processed keeps it from stopping the run. The value does
not matter: assigning False defuses it too, because only the attribute's existence is tested.

events.py:140-144, core.py:206
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
for value in (True, False):
    ev = log.name(env.event(), f"ev-{value}")
    ev.fail(ValueError("e"))
    ev.defused = value
    log("main", "assigned", value, f"defused={ev.defused}")
log.run()

log.show()
