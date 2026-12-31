"""When an outer condition is processed, it detaches all its inner conditions from their operands too.
An inner condition that has not fired by then never will, even if another process waits for it:
`watcher` waits for ever although both `a` and `b` happen. (Accidental: meant to free memory.)

events.py:571, events.py:585-589
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
a, b, c = (log.name(env.timeout(t), name) for name, t in (("a", 1), ("b", 3), ("c", 2)))
inner = log.name(a & b, "a&b")


def p():
    yield log.name(inner | c, "(a&b)|c")
    log("p", "resumed")


def watcher():
    yield inner
    log("watcher", "resumed")


env.process(p())
w = env.process(watcher())
log.run()
log("main", "at-the-end", f"inner-triggered={inner.triggered} watcher-alive={w.is_alive}")

log.show()
