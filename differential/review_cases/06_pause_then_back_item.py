"""Finding 3 with a store. A process has got its item in get & timeout(3), is interrupted at 1,
pauses for 1 and goes back to the condition. Prints: 5:7.0@3.0"""
import simpy

env = simpy.Environment()
store = simpy.Store(env, 1)


def p():
    get = store.get()
    both = get & env.timeout(3)
    try:
        result = yield both
    except simpy.Interrupt:
        yield env.timeout(1)
        result = yield both
    print(f"5:{float(result[get]) if get in result else 0.0}@{float(env.now)}")


def strike(victim):
    yield env.timeout(1)
    victim.interrupt()


store.put(7)
env.process(strike(env.process(p())))
env.run()
