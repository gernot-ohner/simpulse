"""Finding 2. A process is interrupted in (timeout(3) & timeout(3)) | timeout(9) and goes back to the
inner condition alone. Prints: 2:1.0@3.0"""
import simpy

env = simpy.Environment()


def p():
    inner = env.timeout(3) & env.timeout(3)
    try:
        yield inner | env.timeout(9)
    except simpy.Interrupt:
        yield inner
    print(f"2:1.0@{float(env.now)}")


def strike(victim):
    yield env.timeout(1)
    victim.interrupt()


env.process(strike(env.process(p())))
env.run()
