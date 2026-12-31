"""The random models of model.blood, made from the same seeds and run in SimPy.

Usage: python -I model.py FIRST_SEED COUNT   one line per model: the seed, then the log
       python -I model.py show SEED          the capacities and programs of one model
"""
import sys

import simpy

MASK = (1 << 64) - 1
HOLD, REQUEST, RELEASE, RACE, INTERRUPT = 0, 100, 200, 300, 400


class Gen:
    def __init__(self, seed):
        self.state = seed

    def pick(self, n):
        self.state = (self.state * 6364136223846793005 + 1442695040888963407) & MASK
        return (self.state >> 33) % n

    def pause(self, program):
        if self.pick(4) == 0:
            target = self.pick(self.count)
            program.append(INTERRUPT + 10 * target + self.pick(4))
        d = self.pick(6)
        if d < 4:
            program.append(HOLD + d)

    def take(self, program, resource):
        if self.pick(3) == 0:
            patience = self.pick(8)
            program.append(RACE + 10 * resource + patience)
        else:
            program.append(REQUEST + 10 * resource)

    def program(self):
        program = []
        for _ in range(1 + self.pick(3)):
            self.pause(program)
            outer = self.pick(3)
            self.take(program, outer)
            self.pause(program)
            if self.pick(2) == 0:
                inner = (outer + 1 + self.pick(2)) % 3
                self.take(program, inner)
                self.pause(program)
                outer_first = self.pick(2) == 0
                program.append(RELEASE + 10 * (outer if outer_first else inner))
                self.pause(program)
                program.append(RELEASE + 10 * (inner if outer_first else outer))
            else:
                program.append(RELEASE + 10 * outer)
        return program


def generate(seed):
    g = Gen(seed)
    capacities = [1 + g.pick(2) for _ in range(3)]
    g.count = 2 + g.pick(4)
    return capacities, [g.program() for _ in range(g.count)]


class First(simpy.Event):
    """Resumes the process that waits for it from within the callback of the first of
    `events`, and has that event as its value. SimPy's own `a | b` is an event of its own,
    which is processed later; two waits that a simpulse process has at once are not."""

    def __init__(self, env, events):
        super().__init__(env)
        for event in events:
            event.callbacks.append(self._first)

    def _first(self, event):
        if self.callbacks is None:
            return
        callbacks, self.callbacks = self.callbacks, None
        self._ok, self._value = True, event
        for callback in callbacks:
            callback(self)


def leave(resource, request):
    """What leaving `with resource.request() as request` does."""
    request.cancel()
    resource.release(request)


def run(capacities, programs):
    env = simpy.Environment()
    resources = [simpy.Resource(env, capacity=units) for units in capacities]
    processes = []
    log = []

    def runner(pid, program):
        held = {}
        for at, code in enumerate(program):
            kind, r, duration = code // 100 * 100, code // 10 % 10, code % 10

            def note(what):
                log.append(f" p{pid}.{at}{what}@{float(env.now)}")

            struck = None

            def wait(event):
                """Yields `event`, again after an interrupt with an odd cause. Returns its
                value, or None after an interrupt with an even cause."""
                nonlocal struck
                while True:
                    try:
                        return (yield event)
                    except simpy.Interrupt as interrupt:
                        note(f"!{interrupt.cause}")
                        struck = interrupt.cause
                        if struck % 2 == 0:
                            return None

            def give_up(request, by_cancel):
                """Leaves the `with` block of the request, or only cancels it. If it is too late
                for that, waits for the unit and gives it back."""
                if not by_cancel:
                    leave(resources[r], request)
                    return
                request.cancel()
                while request.triggered and not request.processed:
                    try:
                        yield request
                        note(f"^r{r}")
                        resources[r].release(request)
                    except simpy.Interrupt as interrupt:
                        note(f"!{interrupt.cause}")

            if kind == HOLD:
                if (yield from wait(env.timeout(duration, "over"))):
                    note("=")
            elif kind == REQUEST:
                request = resources[r].request()
                yield from wait(request)
                # A grant has no value. An interrupt gets here only before the grant does.
                if request.processed:
                    held[r] = request
                    note(f"+r{r}")
                else:
                    yield from give_up(request, struck == 2)
            elif kind == RACE:
                request = resources[r].request()
                winner = yield from wait(First(env, [request, env.timeout(duration % 4)]))
                if winner is request:
                    held[r] = request
                    note(f"+r{r}")
                elif winner is None:
                    yield from give_up(request, struck == 2)
                else:
                    note(f"~r{r}")
                    yield from give_up(request, duration >= 4)
            elif kind == INTERRUPT:
                if r != pid and processes[r].is_alive:
                    processes[r].interrupt(duration)
            elif r in held:
                note(f"-r{r}")
                resources[r].release(held.pop(r))

    for pid, program in enumerate(programs):
        processes.append(env.process(runner(pid, program)))
    env.run()
    return "".join(log)


NAMES = {HOLD: "hold {d}", REQUEST: "request r{r}", RELEASE: "release r{r}", RACE: "race r{r} against {d}",
         INTERRUPT: "interrupt p{r} with {d}"}


def show(seed):
    capacities, programs = generate(seed)
    print("capacities:", *(f"r{r}={units}" for r, units in enumerate(capacities)))
    for pid, program in enumerate(programs):
        print(f"p{pid}:", ", ".join(NAMES[code // 100 * 100].format(r=code // 10 % 10, d=code % 10) for code in program))


if __name__ == "__main__":
    if sys.argv[1] == "show":
        show(int(sys.argv[2]))
    else:
        first, count = int(sys.argv[1]), int(sys.argv[2])
        for seed in range(first, first + count):
            print(f"{seed}{run(*generate(seed))}")
