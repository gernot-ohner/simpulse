"""An event can be an operand of several conditions, and each of them has a place of its own among
the callbacks of the event. `p` waits for `(a & b) | (a & c)`. `q` is interrupted in `one = s | x`,
makes `two = s | y`, and goes back to `one`. In between `r` has begun to wait for `s`. When `s`
happens, `one` is triggered first, then `r` is resumed, then `two` is triggered.

events.py:544-548, core.py:203
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
s = log.name(env.event(), "s")


def p():
    a, b, c = (log.name(env.timeout(t), name) for name, t in (("a", 2), ("b", 9), ("c", 3)))
    yield log.name(log.name(a & b, "a&b") | log.name(a & c, "a&c"), "(a&b)|(a&c)")
    log("p", "resumed", f"a={a.processed} b={b.processed} c={c.processed}")


def q():
    one = log.name(s | env.event(), "one")
    try:
        yield one
    except simpy.Interrupt:
        two = log.name(s | env.event(), "two")
    yield one
    log("q", "resumed", f"two={two.processed}")
    yield two
    log("q", "resumed", f"two={two.processed}")


def r():
    yield env.timeout(0.5)
    yield s
    log("r", "resumed")
    yield env.timeout(0)
    log("r", "resumed")


def boss(victim):
    yield env.timeout(1)
    victim.interrupt()
    yield env.timeout(3)
    s.succeed()


env.process(p())
victim = env.process(q())
env.process(r())
env.process(boss(victim))
log.run()

log.show()
