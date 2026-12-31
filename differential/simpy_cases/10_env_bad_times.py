"""run(until=t) raises ValueError unless t is later than the clock; t equal to the clock is refused
too. A negative delay raises ValueError. Nothing is scheduled in either case.

core.py:235-238, events.py:236-237
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
env.timeout(3)
log.run()
attempts = {
    "run-until-now": lambda: env.run(until=3),
    "run-until-past": lambda: env.run(until=1),
    "negative-timeout": lambda: env.timeout(-1),
}
for what, attempt in attempts.items():
    try:
        attempt()
    except ValueError as error:
        log("main", what, error)
log("main", "peek", env.peek())

log.show()
