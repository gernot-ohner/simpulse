"""The long models of churn.blood, made from the same seeds and run in SimPy.

Usage: python -I churn.py FIRST_SEED COUNT ROUNDS   the logs, one after the other
"""
import sys

import simpy
from simpy.resources.resource import Preempted

MASK = (1 << 64) - 1
BY_TIME, BY_SIGNAL, BY_END, BY_UNIT, BY_AMOUNT, BY_PUT, BY_GET, BY_ALL = range(8)


class World:
    def __init__(self, rounds):
        self.env = simpy.Environment()
        self.rounds = rounds
        self.signals = [self.env.event()]
        self.processes, self.pids = [], {}
        self.resources = [simpy.Resource(self.env, 2), simpy.PreemptiveResource(self.env, 1)]
        self.tank = simpy.Container(self.env, capacity=3, init=1)
        self.store = simpy.Store(self.env, 2)
        self.log = []

    def add(self, run):
        process = self.env.process(run)
        self.pids[process] = len(self.processes)
        self.processes.append(process)

    def source(self, seed):
        for r in range(self.rounds + 13):
            old = self.signals[max(r - 12, 0)]
            if not old.triggered:
                old.succeed(9)
            if r < self.rounds:
                self.signals.append(self.env.event())
                for _ in range(2 if r % 3 == 2 else 1):
                    self.add(Churner(self, len(self.processes), 7919 * seed + int(self.env.now)).run())
            if r < self.rounds + 12:
                yield self.env.timeout(1)
        return 0


class Churner:
    def __init__(self, world, pid, state):
        self.world, self.env, self.pid = world, world.env, pid
        self.state = 7919 * state + pid
        self.mode = 0
        self.leaves, self.stash, self.units = [], [], []

    def draw(self, n):
        self.state = (self.state * 6364136223846793005 + 1442695040888963407) & MASK
        return (self.state >> 33) % n

    def note(self, code, value):
        self.world.log.append(f"p{self.pid}.{code}={value}@{int(self.env.now)}")

    def rounds_over(self):
        return min(int(self.env.now), self.world.rounds)

    def some_number(self, n):
        if self.draw(4) == 0:
            return self.draw(n)
        return n - 1 - self.draw(min(n, 6))

    def some_signal(self):
        return self.world.signals[self.some_number(self.rounds_over() + 1)]

    def somebody(self):
        k = self.rounds_over()
        p = self.some_number(1 + k + k // 3)
        return 0 if p == self.pid else p

    def bits(self):
        return int("1" + "".join("1" if e.processed else "0" for _, _, e in self.leaves), 2)

    def close_up(self, told):
        for kind, what, event in self.leaves:
            come = event.processed
            if kind == BY_UNIT:
                if told and come:
                    self.units.append((what, event))
                    self.note(2, what)
                else:
                    event.cancel()
                    self.world.resources[what].release(event)
            elif kind == BY_GET and told and come:
                self.note(3, event.value)
            elif BY_AMOUNT <= kind <= BY_GET:
                event.cancel()
            elif not come:
                self.draw(2)
        self.leaves = []

    def or_after(self, d):
        limit = self.env.timeout(d)
        last = self.leaves[-1][2]
        self.leaves.append((BY_TIME, 0, limit))
        self.leaves.append((BY_ALL, 0, self.env.any_of([last, limit])))

    def give_unit(self):
        what, event = self.units.pop()
        self.note(6, len(self.units))
        self.world.resources[what].release(event)

    def run(self):
        self.left = 1 + self.draw(5)
        target = self.live(9, 0)
        while target is not None:
            cause, lost = 9, 0
            try:
                yield target
            except simpy.Interrupt as interrupt:
                cause = interrupt.cause
                if isinstance(cause, Preempted):
                    cause, lost = self.world.pids[cause.by] % 4, 1
            target = self.live(cause, lost)
        value = self.draw(5)
        self.note(5, value)
        return value

    def live(self, cause, lost):
        """Reacts to a wake. Returns the event that the process waits for next, or None."""
        if self.mode > 0:
            self.note(0, 1000 * (10 * (2 * self.mode + lost) + cause) + self.bits())
            if cause == 9:
                if self.mode == 2 and not self.leaves[-1][2].processed:
                    self.mode = 1
                    return self.leaves[-1][2]
                self.close_up(True)
            else:
                way = self.draw(4)
                if way == 0 and self.mode == 1:
                    self.mode = 2
                    return self.env.timeout(self.draw(3))
                if way == 1:
                    if not self.leaves[-1][2].processed:
                        self.mode = 1
                        return self.leaves[-1][2]
                    self.close_up(True)
                elif way == 2 and not any(BY_UNIT <= kind <= BY_GET for kind, _, _ in self.leaves):
                    self.stash, self.leaves = self.leaves, []
                else:
                    self.close_up(False)
        self.mode = 1
        world, env = self.world, self.env
        while self.left > 0:
            self.left -= 1
            if self.units and self.draw(2) == 0:
                self.give_unit()
            op = self.draw(12)
            if op < 2:
                self.leaves = [(BY_TIME, 0, env.timeout(self.draw(3)))]
                return self.leaves[-1][2]
            if op == 2:
                signal, value = self.some_signal(), self.draw(5)
                if not signal.triggered:
                    signal.succeed(value)
            elif op == 3:
                other, cause = self.somebody(), self.draw(4)
                if other != 0 and world.processes[other].is_alive:
                    world.processes[other].interrupt(cause)
            elif op < 6:
                self.leaves = [(BY_SIGNAL, 0, self.some_signal())]
                if op == 5:
                    self.or_after(1 + self.draw(3))
                return self.leaves[-1][2]
            elif op == 6:
                self.leaves = [(BY_END, 0, world.processes[self.somebody()])]
                self.or_after(1 + self.draw(3))
                return self.leaves[-1][2]
            elif op == 7:
                r = 0 if self.draw(2) == 0 or self.units else 1
                priority = self.draw(3)
                resource = world.resources[r]
                event = resource.request() if r == 0 else resource.request(priority=priority, preempt=True)
                self.leaves = [(BY_UNIT, r, event)]
                self.or_after(self.draw(4))
                return self.leaves[-1][2]
            elif op == 8:
                event = world.tank.put(1) if self.draw(2) == 0 else world.tank.get(1)
                self.leaves = [(BY_AMOUNT, 0, event)]
                self.or_after(self.draw(4))
                return self.leaves[-1][2]
            elif op == 9:
                if self.draw(2) == 0:
                    self.leaves = [(BY_PUT, 0, world.store.put(10 * self.pid + self.left))]
                else:
                    self.leaves = [(BY_GET, 0, world.store.get())]
                self.or_after(self.draw(4))
                return self.leaves[-1][2]
            elif op == 10:
                a, b = self.some_signal(), world.processes[self.somebody()]
                e = env.timeout(self.draw(3))
                self.leaves = [(BY_SIGNAL, 0, a), (BY_END, 0, b), (BY_TIME, 0, e)]
                self.leaves.append((BY_ALL, 0, env.all_of([a, b, e])))
                self.or_after(3)
                return self.leaves[-1][2]
            elif self.stash:
                self.leaves, self.stash = self.stash, []
                self.note(4, self.bits())
                if not self.leaves[-1][2].processed:
                    return self.leaves[-1][2]
                self.close_up(True)
        while self.units:
            self.give_unit()
        return None


def churn(seed, rounds):
    world = World(rounds)
    world.add(world.source(seed))
    world.env.run()
    r = world.resources
    return world.log + [
        "signals " + " ".join(str(s.value if s.triggered else 99) for s in world.signals),
        "ends " + " ".join(str(p.value if p.triggered else 99) for p in world.processes),
        f"left {r[0].count} {r[1].count} {world.tank.level} {len(world.store.items)}",
    ]


if __name__ == "__main__":
    first, count, rounds = map(int, sys.argv[1:])
    for seed in range(first, first + count):
        print(f"model {seed}")
        print("\n".join(churn(seed, rounds)))
