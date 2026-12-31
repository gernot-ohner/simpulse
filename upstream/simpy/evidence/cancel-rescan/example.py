import simpy

def getter(env, name, tank, amount, patience):
    with tank.get(amount) as req:
        result = yield req | env.timeout(patience)
        print(env.now, name, 'got it' if req in result else 'gave up')

env = simpy.Environment()
tank = simpy.Container(env, capacity=10, init=3)
env.process(getter(env, 'big', tank, amount=5, patience=1))
env.process(getter(env, 'small', tank, amount=1, patience=100))
env.run()
