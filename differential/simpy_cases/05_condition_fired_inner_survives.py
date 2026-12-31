"""An inner condition that has fired when the outer one is processed is still processed, and a
process that goes back to it is resumed. What is inside the inner condition is detached all the
same: `innermost` never fires, although `s2` happens before `inner` is processed.

events.py:571, events.py:585-589
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
s0, s1, s2, z = (log.name(env.event(), name) for name in ("s0", "s1", "s2", "z"))
innermost = log.name(simpy.AllOf(env, [s2]), "all(s2)")
inner = log.name(innermost | s1, "all(s2)|s1")


def p():
    yield log.name(inner | s0, "(all(s2)|s1)|s0")
    log("p", "resumed", f"inner-triggered={inner.triggered} inner-processed={inner.processed}")
    yield inner
    log("p", "resumed", f"s2-processed={s2.processed} innermost-triggered={innermost.triggered}")
    yield env.timeout(1)
    log("p", "resumed", f"innermost-triggered={innermost.triggered}")


def helper():
    yield z
    s2.succeed()


def boss():
    yield env.timeout(1)
    s0.succeed()
    z.succeed()
    s1.succeed()


env.process(p())
env.process(helper())
env.process(boss())
log.run()

log.show()
