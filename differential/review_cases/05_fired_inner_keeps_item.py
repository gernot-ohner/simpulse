"""Finding 1 with a store. outer = (get & s1) | s0, as in 01: the process goes back to the inner
condition, which has fired, and finds the item in its value. Prints: 5:7.0@1.0"""
import simpy

env = simpy.Environment()
s0, s1, store = env.event(), env.event(), simpy.Store(env, 1)


def p():
    get = store.get()
    inner = get & s1
    yield inner | s0
    result = yield inner
    print(f"5:{float(result[get]) if get in result else 0.0}@{float(env.now)}")


def fire():
    yield env.timeout(1)
    s0.succeed()
    s1.succeed()


store.put(7)
env.process(p())
env.process(fire())
env.run()
