"""Two machines that break down and share one repairman. The times of the finished parts are
those that machine_tests.blood works out by hand and gets from simpulse."""
import simpy

REPAIR = 3
HORIZON = 20


def run():
    env = simpy.Environment()
    repairman = simpy.Resource(env, capacity=1)
    parts = []

    def machine(name, work):
        while True:
            left = work
            while left > 0:
                start = env.now
                try:
                    yield env.timeout(left)
                    left = 0
                except simpy.Interrupt:
                    left -= env.now - start
                    with repairman.request() as req:
                        yield req
                        yield env.timeout(REPAIR)
            parts.append((name, env.now))

    def breaker(target, at):
        for time in at:
            yield env.timeout(time - env.now)
            target.interrupt()

    a = env.process(machine("A", 4))
    b = env.process(machine("B", 5))
    env.process(breaker(a, [6, 13]))
    env.process(breaker(b, [7]))
    env.run(until=HORIZON)
    return parts


parts = run()
print("parts finished:", parts)
assert parts == [("A", 4), ("B", 5), ("A", 11), ("B", 15), ("A", 18)]
