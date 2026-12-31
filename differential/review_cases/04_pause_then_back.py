"""Finding 3. A process waits for units of a (free) and b (taken until 5), is interrupted at 1,
pauses for 1 and goes back to the condition. Prints: 4:1.0@5.0"""
import simpy

env = simpy.Environment()
a, b = simpy.Resource(env, 1), simpy.Resource(env, 1)


def block():
    with b.request() as mine:
        yield mine
        yield env.timeout(5)


def p():
    both = a.request() & b.request()
    while True:
        try:
            yield both
            break
        except simpy.Interrupt:
            yield env.timeout(1)
    print(f"4:1.0@{float(env.now)}")


def strike(victim):
    yield env.timeout(1)
    victim.interrupt()


env.process(block())
env.process(strike(env.process(p())))
env.run()
