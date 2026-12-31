"""A condition whose operand was processed long ago is triggered while it is being constructed. Yielding
it still costs one event, so other events of the instant run first; yielding the processed operand
itself would go on at once (03_event_yield_processed).

events.py:544-546, events.py:606
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
done, never = log.name(env.event(), "done"), log.name(env.event(), "never")
done.succeed("v")


def p():
    yield env.timeout(1)
    condition = log.name(done | never, "done|never")
    log("p", "constructed", f"triggered={condition.triggered}")
    result = yield condition
    log("p", "resumed", result)


def bystander():
    yield env.timeout(1)
    log("bystander", "runs")


env.process(p())
env.process(bystander())
log.run()

log.show()
