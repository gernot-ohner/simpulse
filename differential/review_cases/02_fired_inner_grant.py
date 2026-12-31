"""Finding 1, second form. outer = (request | s1) | s0. At time 1 come s0, the release of the unit and
s1, in this order. The outer condition is processed, then the grant, then the inner condition. The
process goes back to the inner condition and is resumed by it, not by the grant.
Prints: 1:0.0@1.0 2:1.0@1.0 (1 the outer condition, 2 the inner one)."""
import simpy

env = simpy.Environment()
s0, s1, r = env.event(), env.event(), simpy.Resource(env, 1)


def fire():
    mine = r.request()
    yield mine
    yield env.timeout(1)
    s0.succeed()
    r.release(mine)
    s1.succeed()


def p():
    request = r.request()
    inner = request | s1
    yield inner | s0
    print(f"1:{float(inner.processed)}@{float(env.now)}", end=" ")
    result = yield inner
    print(f"2:{float(request in result)}@{float(env.now)}")


env.process(fire())
env.process(p())
env.run()
