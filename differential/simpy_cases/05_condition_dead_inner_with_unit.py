"""A process that waits for a dead inner condition (rule 5.11) is not disturbed by a grant that
comes for it, and an interrupt gets it out. The requests are its own then: `late` is granted at 3,
while `p` waits for `early & late & never`, which died at 1.

events.py:309, events.py:571, events.py:585-589
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
one, two = simpy.Resource(env), simpy.Resource(env)


def user():
    with two.request() as mine:
        yield mine
        yield env.timeout(3)


def p():
    early, late = one.request(), two.request()
    inner = log.name(early & late & env.event(), "inner")
    yield log.name(inner | env.timeout(1), "outer")
    log("p", "resumed", f"early={early.processed} late={late.processed}")
    try:
        yield inner
    except simpy.Interrupt:
        log("p", "interrupted", f"early={early.processed} late={late.processed}")
    one.release(early)
    two.release(late)
    yield env.timeout(1)
    log("p", "resumed", f"in-use={one.count + two.count}")


def boss(victim):
    yield env.timeout(5)
    victim.interrupt()


env.process(user())
env.process(boss(env.process(p())))
log.run()

log.show()
