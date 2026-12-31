import simpy

def careless(res):
    yield res.request(priority=1)  # ends without a release

def urgent(env, res):
    yield env.timeout(1)
    try:
        res.request(priority=0)
    except RuntimeError as error:
        print('request() raised:', str(error).split(' object')[0], '...')
    print('users:', res.count, 'queue:', len(res.queue))

env = simpy.Environment()
res = simpy.PreemptiveResource(env, capacity=1)
env.process(careless(res))
env.process(urgent(env, res))
env.run()
