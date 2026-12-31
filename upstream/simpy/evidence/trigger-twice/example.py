import simpy

env = simpy.Environment()
source, event = env.event(), env.event()
source.succeed('new')
event.succeed('old')
try:
    event.trigger(source)
except RuntimeError as error:
    print('trigger() raised:', 'has already been triggered' in str(error))
try:
    env.run()
except TypeError as error:
    print('run() raised TypeError:', error)
print('value:', event.value)
