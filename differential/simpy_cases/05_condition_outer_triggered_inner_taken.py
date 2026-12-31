"""An outer condition kills its inner ones when it is processed, not when it is triggered. At 2
`outer` is triggered; before it is processed, `p` is interrupted and waits for `inner`, and the
last operand of `inner` happens. That still counts, and `p` is resumed.

events.py:309, events.py:544-548, events.py:571
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def p():
    limit = log.name(env.timeout(2), "limit")
    yield env.timeout(1)
    inner = log.name(env.timeout(1) & env.timeout(0), "inner")
    outer = log.name(limit | inner, "outer")
    try:
        yield outer
    except simpy.Interrupt:
        log("p", "interrupted", f"outer={outer.triggered}/{outer.processed} inner={inner.triggered}")
    yield inner
    log("p", "resumed", f"outer={outer.processed}")


def boss(victim):
    yield env.timeout(2)
    victim.interrupt()


env.process(boss(env.process(p())))
log.run()

log.show()
