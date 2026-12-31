"""The random models of model.blood, made from the same seeds and run in SimPy.

Usage: python -I model.py FIRST_SEED COUNT   one line per model: the seed, then the log
       python -I model.py show SEED          the capacities and programs of one model
"""
import sys

import simpy

MASK = (1 << 64) - 1
HOLD, REQUEST, RELEASE = 0, 10, 20


class Gen:
    def __init__(self, seed):
        self.state = seed

    def pick(self, n):
        self.state = (self.state * 6364136223846793005 + 1442695040888963407) & MASK
        return (self.state >> 33) % n

    def pause(self, program):
        d = self.pick(6)
        if d < 4:
            program.append(HOLD + d)

    def program(self):
        program = []
        for _ in range(1 + self.pick(3)):
            self.pause(program)
            outer = self.pick(3)
            program.append(REQUEST + outer)
            self.pause(program)
            if self.pick(2) == 0:
                inner = (outer + 1 + self.pick(2)) % 3
                program.append(REQUEST + inner)
                self.pause(program)
                outer_first = self.pick(2) == 0
                program.append(RELEASE + (outer if outer_first else inner))
                self.pause(program)
                program.append(RELEASE + (inner if outer_first else outer))
            else:
                program.append(RELEASE + outer)
        return program


def generate(seed):
    g = Gen(seed)
    capacities = [1 + g.pick(2) for _ in range(3)]
    return capacities, [g.program() for _ in range(2 + g.pick(4))]


def run(capacities, programs):
    env = simpy.Environment()
    resources = [simpy.Resource(env, capacity=units) for units in capacities]
    log = []

    def runner(pid, program):
        held = {}
        for at, code in enumerate(program):
            if code < REQUEST:
                yield env.timeout(code - HOLD)
            elif code < RELEASE:
                r = code - REQUEST
                held[r] = resources[r].request()
                yield held[r]
                log.append(f" p{pid}.{at}+r{r}@{float(env.now)}")
            else:
                r = code - RELEASE
                log.append(f" p{pid}.{at}-r{r}@{float(env.now)}")
                resources[r].release(held.pop(r))

    for pid, program in enumerate(programs):
        env.process(runner(pid, program))
    env.run()
    return "".join(log)


def show(seed):
    capacities, programs = generate(seed)
    print("capacities:", *(f"r{r}={units}" for r, units in enumerate(capacities)))
    for pid, program in enumerate(programs):
        steps = []
        for code in program:
            if code < REQUEST:
                steps.append(f"hold {code - HOLD}")
            elif code < RELEASE:
                steps.append(f"request r{code - REQUEST}")
            else:
                steps.append(f"release r{code - RELEASE}")
        print(f"p{pid}:", ", ".join(steps))


if __name__ == "__main__":
    if sys.argv[1] == "show":
        show(int(sys.argv[2]))
    else:
        first, count = int(sys.argv[1]), int(sys.argv[2])
        for seed in range(first, first + count):
            print(f"{seed}{run(*generate(seed))}")
