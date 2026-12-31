"""Every level of nesting costs one more event: in `(a | b) | c` the process is resumed two events after
`a` but one event after `c`. `x | y | z` is nested like that; it is not flattened.

events.py:209-213, events.py:548, events.py:606
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def p():
    for due in ("a", "c"):
        times = {"a": 9, "b": 9, "c": 9, due: 1}
        a, b, c = (log.name(env.timeout(t), name) for name, t in times.items())
        inner = log.name(a | b, "a|b")
        yield log.name(inner | c, "(a|b)|c")
        log("p", "resumed-by", due)
        yield env.timeout(20)


env.process(p())
log.run()

log.show()
