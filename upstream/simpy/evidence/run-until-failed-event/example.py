import simpy

def failing(env):
    yield env.timeout(1)
    raise ValueError('spam')

def waiter(env, proc):
    yield env.timeout(0.5)
    try:
        yield proc
    except ValueError:
        print('waiter: resumed at', env.now)

def run(env, until=None):
    try:
        print('run() returned', repr(env.run(until)))
    except ValueError as error:
        print('run() raised', repr(error))

print('1. a waiter that attached after the call of run()')
env = simpy.Environment()
proc = env.process(failing(env))
env.process(waiter(env, proc))
run(env, until=proc)
run(env)

print('2. the same call twice, nobody handles the failure')
env = simpy.Environment()
proc = env.process(failing(env))
run(env, until=proc)
run(env, until=proc)

print('3. a waiter that attached before the call handles the failure')
env = simpy.Environment()
proc = env.process(failing(env))
env.process(waiter(env, proc))
run(env, until=0.75)
run(env, until=proc)
