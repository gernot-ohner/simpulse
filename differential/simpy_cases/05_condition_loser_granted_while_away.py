"""An interrupted process pauses. Its condition `request | timeout` is over at 3, and the request is
granted at 5. Nothing of that disturbs the pause. When the process yields the condition at 10, its
value has the timeout only, but the request has been processed and has the unit.

events.py:309, events.py:431-436, events.py:571
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
resource = simpy.Resource(env)


def user():
    with resource.request() as mine:
        yield mine
        yield env.timeout(5)


def p():
    ask, limit = resource.request(), env.timeout(3)
    either = log.name(ask | limit, "either")
    try:
        yield either
    except simpy.Interrupt:
        log("p", "interrupted")
    yield env.timeout(9)
    log("p", "resumed", f"either={either.processed} ask={ask.processed}")
    result = yield either
    log("p", "resumed", f"ask-in-result={ask in result} in-use={resource.count}")
    resource.release(ask)


def boss(victim):
    yield env.timeout(1)
    victim.interrupt()


env.process(user())
env.process(boss(env.process(p())))
log.run()
log("main", "at-the-end", f"in-use={resource.count}")

log.show()
