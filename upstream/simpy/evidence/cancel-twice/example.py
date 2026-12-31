import simpy

def customer(env, res):
    with res.request() as req:
        yield req | env.timeout(1)
        req.cancel()
    print('done at', env.now)

env = simpy.Environment()
res = simpy.Resource(env, capacity=1)
res.request()  # keeps the resource busy
env.process(customer(env, res))
try:
    env.run()
except ValueError as error:
    print('ValueError:', error)
