"""Finding 1. outer = (request & s1) | s0. s0 decides the outer condition; s1 is processed before the
outer condition is, so the inner condition has fired (rule 5.11 spares it). The process goes back
to the inner condition and is resumed by its event, with the unit.
Prints: 1:0.0@1.0 2:1.0@1.0 (1 the outer condition, 2 the inner one)."""
import simpy

env = simpy.Environment()
s0, s1, r = env.event(), env.event(), simpy.Resource(env, 1)


def p():
    request = r.request()
    inner = request & s1
    yield inner | s0
    print(f"1:{float(inner.processed)}@{float(env.now)}", end=" ")
    result = yield inner
    print(f"2:{float(request in result)}@{float(env.now)}")


def fire():
    yield env.timeout(1)
    s0.succeed()
    s1.succeed()


env.process(p())
env.process(fire())
env.run()
