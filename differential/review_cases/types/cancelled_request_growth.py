"""Finding 2: SimPy takes a cancelled request out of the queue of a PriorityResource at once.

Three processes keep the only unit busy with two of them in line; a fourth asks with a worse
priority and cancels after 1. Prints how many request objects are alive after 1,000 and after
10,000 rounds.
"""
import gc

import simpy
from simpy.resources.resource import PriorityRequest


def regular(env, res):
    while True:
        req = res.request(priority=0)
        yield req
        yield env.timeout(1)
        res.release(req)


def reneger(env, res):
    while True:
        req = res.request(priority=5, preempt=False)
        yield env.timeout(1)
        req.cancel()


env = simpy.Environment()
res = simpy.PriorityResource(env, capacity=1)
for _ in range(3):
    env.process(regular(env, res))
env.process(reneger(env, res))
for rounds in (1_000, 10_000):
    env.run(until=rounds + 0.25)
    gc.collect()
    alive = sum(isinstance(o, PriorityRequest) for o in gc.get_objects())
    print(rounds, "rounds:", alive, "requests alive, queue", len(res.queue), "users", len(res.users))
