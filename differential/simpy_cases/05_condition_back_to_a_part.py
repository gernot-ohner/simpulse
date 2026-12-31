"""An interrupted process can wait for a part of its condition, an inner condition too, and for the
whole again after that. The outer condition lives on in the meantime. `p` gets the inner one at 3
and the outer one after it. For `q` the outer condition is processed at 2, which kills the
inner one while `q` waits for it (rule 5.11): it waits for ever.

events.py:309, events.py:544-548, events.py:571, events.py:585-589
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def p(name, limit):
    a, b, c = (log.name(env.timeout(t), f"{name}-{t}") for t in (2, 3, limit))
    inner = log.name(a & b, f"{name}-inner")
    outer = log.name(inner & c if name == "p" else inner | c, f"{name}-outer")
    try:
        yield outer
    except simpy.Interrupt:
        log(name, "interrupted")
    yield a if name == "p" else inner
    log(name, "resumed", f"a={a.processed}")
    yield inner
    log(name, "resumed", f"inner={inner.processed}")
    yield outer
    log(name, "resumed", f"outer={outer.processed}")


def boss(victims):
    yield env.timeout(1)
    for victim in victims:
        victim.interrupt()


victims = [env.process(p("p", 5)), env.process(p("q", 2))]
env.process(boss(victims))
log.run()
log("main", "at-the-end", f"q-alive={victims[1].is_alive}")

log.show()
