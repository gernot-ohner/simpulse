"""An item stays with its get when nobody hears of it. `p` is interrupted in `yield get` and
pauses; the item comes at 2, and yielding the get again at 4 returns it at once. `q` waits for
`get | timeout(1)`, the time limit wins, and the item comes at 2 all the same. The get still has it.

events.py:309, events.py:431-436, events.py:576-589
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)
stores = [simpy.Store(env), simpy.Store(env)]


def p():
    get = stores[0].get()
    try:
        yield get
    except simpy.Interrupt:
        log("p", "interrupted")
        yield env.timeout(3)
        log("p", "back", f"processed={get.processed}")
        log("p", "resumed", f"item={(yield get)}")


def q():
    get = stores[1].get()
    result = yield get | env.timeout(1)
    log("q", "resumed", f"in-result={get in result}")
    yield env.timeout(3)
    log("q", "back", f"processed={get.processed}")
    log("q", "resumed", f"item={(yield get)}")


def boss(victim):
    yield env.timeout(1)
    victim.interrupt()
    yield env.timeout(1)
    for store in stores:
        store.put("spam")


env.process(boss(env.process(p())))
env.process(q())
log.run()

log.show()
