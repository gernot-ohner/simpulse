"""A condition goes on collecting while its process is away. `p` is interrupted at 1 in
`request & get & timeout(4)` and pauses. The unit is granted at 2 and the item comes at 3, and
neither resumes the process. After a pause of 2.5 it goes back to the condition, which is still to
come. `q` does the same and pauses for 9: the condition is over by then, and yielding it
goes on at once. Both find the item and their unit.

events.py:309, events.py:563-574, events.py:431-436
"""
import sys

sys.path.insert(0, __file__.rpartition("/")[0])

import simpy
from _trace import Trace

env = simpy.Environment()
log = Trace(env)


def user(resource):
    with resource.request() as mine:
        yield mine
        yield env.timeout(2)


def p(name, pause, resource, store):
    request, get = resource.request(), store.get()
    everything = log.name(request & get & env.timeout(4), f"{name}-all")
    try:
        yield everything
    except simpy.Interrupt:
        log(name, "interrupted")
        yield env.timeout(pause)
        log(name, "back", f"processed={everything.processed}")
        result = yield everything
    log(name, "resumed", f"unit={request in result} item={result[get]}")


def boss(victim, store):
    yield env.timeout(1)
    victim.interrupt()
    yield env.timeout(2)
    store.put("spam")


for name, pause in (("p", 2.5), ("q", 9)):
    resource, store = simpy.Resource(env), simpy.Store(env)
    env.process(user(resource))
    env.process(boss(env.process(p(name, pause, resource, store)), store))
log.run()

log.show()
