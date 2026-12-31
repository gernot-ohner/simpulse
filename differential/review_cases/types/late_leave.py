"""A process loses twelve requests to a preemption before it hears of the grants, keeps them all, and
gives up the first one much later. The release event of that (rule 7.8) lets `pushy` preempt `low`,
which nothing else had made it do (rule 7.13). Prints: low@20 lost@30 pushy@30"""
import simpy

env = simpy.Environment()
res = simpy.PreemptiveResource(env, 1)
log = []


def loser():
    asks = []
    for i in range(12):
        asks.append(res.request(priority=9))
        try:
            yield asks[-1]
        except simpy.Interrupt:
            pass
        yield env.timeout(1)
    yield env.timeout(30 - env.now)
    res.release(asks[0])


def winner():
    for i in range(12):
        ask = res.request(priority=0)
        yield ask
        res.release(ask)
        yield env.timeout(1)


def low():
    yield env.timeout(20)
    ask = res.request(priority=5)
    yield ask
    log.append(f"low@{env.now}")
    try:
        yield env.timeout(20)
    except simpy.Interrupt:
        log.append(f"lost@{env.now}")
    res.release(ask)


def polite():
    yield env.timeout(21)
    ask = res.request(priority=0, preempt=False)
    yield ask | env.timeout(2)
    ask.cancel()


def pushy():
    yield env.timeout(22)
    ask = res.request(priority=1)
    yield ask
    log.append(f"pushy@{env.now}")
    res.release(ask)


for part in (loser, winner, low, polite, pushy):
    env.process(part())
env.run()
print(" ".join(log))
