"""Finding 1: SimPy keeps nothing of a request that a preemption ended before its grant was seen.

The victim does not leave a `with` block and does not release. Prints how many request objects
are alive after 1,000 and after 10,000 rounds.
"""
import gc

import simpy
from simpy.resources.resource import PriorityRequest


def victim(env, res):
    while True:
        try:
            yield res.request(priority=9)
        except simpy.Interrupt:
            pass
        yield env.timeout(1)


def winner(env, res):
    while True:
        req = res.request(priority=0)
        yield req
        yield env.timeout(0.5)
        res.release(req)
        yield env.timeout(0.5)


env = simpy.Environment()
res = simpy.PreemptiveResource(env, capacity=1)
env.process(victim(env, res))
env.process(winner(env, res))
for rounds in (1_000, 10_000):
    env.run(until=rounds + 0.25)
    gc.collect()
    alive = sum(isinstance(o, PriorityRequest) for o in gc.get_objects())
    print(rounds, "rounds:", alive, "requests alive, queue", len(res.queue), "users", len(res.users))
