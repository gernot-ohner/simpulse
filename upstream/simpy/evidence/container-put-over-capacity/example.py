import simpy

env = simpy.Environment()
tank = simpy.Container(env, capacity=5)
try:
    tank.put(6)
except ValueError as error:
    print('put(6) raised ValueError:', error)
small = tank.put(1)
env.run()
print('put(1) succeeded:', small.triggered, '| level:', tank.level)
