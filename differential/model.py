"""The random models of model.blood, made from the same seeds and run in SimPy.

Usage: python -I model.py FIRST_SEED COUNT   one line per model: the seed, then the log
       python -I model.py show SEED          the capacities and programs of one model
"""
import sys

import simpy
from simpy.resources.resource import Preempted

MASK = (1 << 64) - 1
HOLD, REQUEST, RELEASE, RACE, INTERRUPT = 0, 100, 200, 300, 400
FIRE, WAIT, AWAIT, EITHER, BOTH, PAIR = 500, 600, 700, 800, 900, 1000
FILL, DRAW, FILL_RACE, DRAW_RACE, FILL_EITHER, DRAW_EITHER, SWAP = range(2000, 2700, 100)
TANK_LEVEL = 2
# Operations on stores; the top of stores.blood says how they are coded.
STORE_WAIT, STORE_RACE, STORE_EITHER, STORE_PAIR, DEALS = 3000, 3100, 3200, 3300, 10000
# A process that waits for random trees; see knots.blood.
KNOT = 3400
RANKED = 10000
PLAIN, RESOURCES = 3, 6
CLASSES = [simpy.Resource] * PLAIN + [simpy.PreemptiveResource] * 2 + [simpy.PriorityResource]


def partner(resource):
    """The second resource of a PAIR."""
    return (resource + 1) % PLAIN if resource < PLAIN else PLAIN + (resource + 1) % PLAIN


class Gen:
    def __init__(self, seed):
        self.state = seed
        self.made = 0

    def pick(self, n):
        self.state = (self.state * 6364136223846793005 + 1442695040888963407) & MASK
        return (self.state >> 33) % n

    def pause(self, program):
        if self.pick(4) == 0:
            target = self.pick(self.count)
            program.append(INTERRUPT + 10 * target + self.pick(4))
        other = self.pick(10)
        if other < 2:
            program.append(FIRE + 10 * self.pick(3) + other)
        if other == 2:
            program.append(WAIT + 10 * self.pick(3))
        if other == 3:
            program.append(AWAIT + 10 * self.pick(self.count))
        if other == 4:
            signal = self.pick(3)
            program.append(BOTH + 10 * signal + self.pick(8))
        if self.pick(4) == 0:
            self.pour(program)
        d = self.pick(6)
        if d < 4:
            program.append(HOLD + d)
        if self.pick(3) == 0:
            self.trade(program)

    def trade(self, program):
        which = self.hot if self.pick(2) == 0 else self.pick(6)
        if self.pick(4) == 0:
            putting = self.pick(2) == 0
            for _ in range(3 + self.pick(4)):
                item = self.new_item(self.pick(2)) if putting else 0
                program.append(DEALS * item + STORE_EITHER + 10 * which + 4 * self.pick(2))
            return
        way = self.pick(8)
        deal = self.deal(which % 3 == 1)
        if way < 2:
            step = STORE_WAIT
        elif way == 2:
            step = STORE_RACE + self.pick(4)
        elif way < 5:
            step = STORE_EITHER + self.pick(8)
        else:
            step = STORE_PAIR + self.pick(6)
        if step >= STORE_PAIR + 3 and deal % 10 == 4:
            self.made += 1
        program.append(DEALS * deal + step + 10 * which)

    def deal(self, filtering):
        if self.pick(2) == 0:
            return self.new_item(self.pick(4))
        if not filtering:
            return 0
        way = self.pick(4)
        if way == 0:
            return 0
        if way == 1:
            return 10 * self.pick(4) + 1
        if way == 2:
            low = self.pick(4)
            return 10 * (11 * low + self.pick(3)) + 2
        return 10 * self.pick(self.made + 1) + 3

    def new_item(self, key):
        self.made += 1
        return 10 * (10 * (self.made - 1) + key) + 4

    def clear_stores(self):
        for which in range(6):
            yield STORE_EITHER + 10 * which + 4
            yield DEALS * self.new_item(which % 3) + STORE_EITHER + 10 * which + 4
        for i in range(18):
            yield STORE_EITHER + 10 * (3 + i // 6)

    def resource(self):
        n = self.pick(8)
        return n if n < PLAIN else PLAIN + (n - PLAIN) // 2

    def rank(self, resource):
        return 0 if resource < PLAIN else RANKED * (1 + self.pick(6))

    def pour(self, program):
        way = self.pick(7)
        amount = 1 + self.pick(4)
        digit = 1 + self.pick(4) if way == 6 else self.pick(8) if way > 1 else 0
        program.append(FILL + 100 * way + 10 * amount + digit)

    def take(self, program, resource):
        rank = self.rank(resource)
        way = self.pick(4)
        if way < 2:
            patience = self.pick(8)
            program.append(rank + (RACE if way == 0 else EITHER) + 10 * resource + patience)
        else:
            program.append(rank + REQUEST + 10 * resource)

    def program(self):
        program = []
        for _ in range(1 + self.pick(3)):
            self.pause(program)
            outer = self.resource()
            if self.pick(6) == 0:
                program.append(self.rank(outer) + PAIR + 10 * outer)
                self.pause(program)
                program += [RELEASE + 10 * outer, RELEASE + 10 * partner(outer)]
                continue
            self.take(program, outer)
            self.pause(program)
            if self.pick(2) == 0:
                inner = (outer + 1 + self.pick(RESOURCES - 1)) % RESOURCES
                self.take(program, inner)
                self.pause(program)
                outer_first = self.pick(2) == 0
                program.append(RELEASE + 10 * (outer if outer_first else inner))
                self.pause(program)
                program.append(RELEASE + 10 * (inner if outer_first else outer))
            else:
                program.append(RELEASE + 10 * outer)
        return program

    def rival(self):
        program = []
        for _ in range(3):
            program.append(HOLD + self.pick(4))
            both = self.pick(4) == 0
            if both:
                program.append(self.rank(PLAIN) + PAIR + 10 * PLAIN)
            else:
                self.take(program, PLAIN)
            program += [HOLD + 1 + self.pick(4), RELEASE + 10 * PLAIN]
            if both:
                program.append(RELEASE + 10 * partner(PLAIN))
        return program

    def knots(self, first):
        knots = 2 + self.pick(2)
        programs = []
        for _ in range(knots):
            seed = self.pick(1000000)
            programs.append([DEALS * seed + KNOT + 4 + self.pick(12)])
        prods = []
        for _ in range(12):
            prods.append(HOLD + (0 if self.pick(4) == 0 else 1))
            target = first + self.pick(knots)
            prods.append(INTERRUPT + 10 * target + self.pick(4))
        return [*programs, prods]


def generate(seed):
    g = Gen(seed)
    capacities = [1 + g.pick(2) for _ in range(RESOURCES)]
    g.count = 2 + g.pick(4)
    g.hot = g.pick(6)
    programs = [g.program() for _ in range(g.count)]
    if g.pick(2) == 0:
        programs += [g.rival() for _ in range(3 + g.pick(2))]
    else:
        programs += g.knots(len(programs))
    return capacities, programs + [[HOLD + 9, FIRE + 9, FIRE + 19, FIRE + 29, *g.clear_stores()]]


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


class Item:
    """An item of a store, ordered by its key alone, as a simpy.PriorityItem is."""

    def __init__(self, handle, key):
        self.handle, self.key = handle, key

    def __lt__(self, other):
        return self.key < other.key


def ask_store(store, deal):
    """Makes the put or the get that `deal` stands for."""
    kind, what = deal % 10, deal // 10
    if kind == 0:
        return store.get()
    if kind == 1:
        return store.get(lambda item: item.key == what)
    if kind == 2:
        return store.get(lambda item: what // 10 <= item.key <= what % 10)
    if kind == 3:
        return store.get(lambda item: item.handle == what)
    return store.put(Item(what // 10, what % 10))


def second_of(code):
    """The store of the second operation of a pair, and its deal."""
    r, digit, deal = code // 10 % 10, code % 10, code // DEALS
    if digit < 3:
        return (r + 1) % 6, 0
    if deal % 10 != 4:
        return r, 0
    handle, key = divmod(deal // 10, 10)
    return r, 10 * (10 * (handle + 1) + 3 - key) + 4


def leave(resource, request):
    """What leaving `with resource.request() as request` does."""
    request.cancel()
    resource.release(request)


TIMES, SIGNALS, ENDS, UNITS, FILLS, DRAWS, PUTS, GETS, ANY, ALL = range(10)
LEAVES = [TIMES, TIMES, SIGNALS, ENDS, UNITS, UNITS, FILLS, DRAWS, PUTS, GETS]


class Node:
    def __init__(self, kind, what, first, event):
        self.kind, self.what, self.first, self.event = kind, what, first, event


def shifted(nodes, by):
    return [Node(n.kind, n.what, n.first + by, n.event) for n in nodes]


class Knot:
    """A process that waits for random trees of conditions, as in knots.blood."""

    def __init__(self, world, pid, code, others):
        self.env, self.resources, self.signals, self.tank, self.stores, self.processes, self.log = world
        self.pid, self.others, self.left = pid, others, code % 100
        self.gen = Gen(code // DEALS)
        self.pick = self.gen.pick
        self.rank = self.pick(6)
        self.wakes = self.mode = 0
        self.nodes, self.kept, self.units = [], [], []

    def note(self, what):
        self.log.append(f" p{self.pid}.{self.wakes}{what}@{float(self.env.now)}")

    def bits(self):
        return int("1" + "".join("1" if n.event.processed else "0" for n in self.nodes), 2)

    def state(self):
        s = 0
        for resource in self.resources:
            s = 30 * s + 10 * len(resource.users) + min(9, len(resource.queue))
        return s

    def leaf(self, first):
        kind, what = LEAVES[self.pick(10)], 0
        if kind == TIMES:
            event = self.env.timeout(self.pick(4))
        elif kind == SIGNALS:
            event = self.signals[self.pick(3)]
        elif kind == ENDS:
            event = self.processes[self.pick(self.others)]
        elif kind == UNITS:
            what = self.pick(RESOURCES)
            if what < PLAIN:
                event = self.resources[what].request()
            else:
                event = self.resources[what].request(priority=self.rank // 2, preempt=self.rank % 2 == 0)
        elif kind == FILLS:
            event = self.tank.put(1 + self.pick(4))
        elif kind == DRAWS:
            event = self.tank.get(1 + self.pick(4))
        elif kind == PUTS:
            what, key = self.pick(6), self.pick(4)
            self.gen.made += 1
            event = self.stores[what].put(Item(1000 + 100 * self.pid + self.gen.made, key))
        else:
            what = self.pick(6)
            deal = 10 * self.pick(4) + 1 if what % 3 == 1 and self.pick(2) == 0 else 0
            event = ask_store(self.stores[what], deal)
        return Node(kind, what, first, event)

    def grow(self, depth):
        nodes, first = self.nodes, len(self.nodes)
        n = 1 + self.pick(3)
        if self.pick(12) == 0:
            n = 0
        members = []
        for _ in range(n):
            way = self.pick(8)
            if way == 0 and nodes:
                members.append(nodes[self.pick(len(nodes))].event)
                continue
            if 0 < way < 3 and depth > 0 and len(nodes) < 12:
                self.grow(depth - 1)
            elif way == 3 and self.kept and len(self.kept[-1]) + len(nodes) < 24:
                nodes += shifted(self.kept.pop(), len(nodes))
            else:
                nodes.append(self.leaf(len(nodes)))
            members.append(nodes[-1].event)
            if self.pick(8) == 0:
                members.append(nodes[-1].event)
        kind = ANY + self.pick(2)
        nodes.append(Node(kind, 0, first, (simpy.AnyOf if kind == ANY else simpy.AllOf)(self.env, members)))

    def part(self, j):
        first = self.nodes[j].first
        return shifted(self.nodes[first:j + 1], -first)

    def settle(self, nodes, spare, told, drop):
        for i, n in enumerate(nodes):
            if spare < len(nodes) and nodes[spare].first <= i <= spare:
                continue
            come = told and n.event.processed
            if n.kind == UNITS:
                if come:
                    self.note(f"+k{n.what}0={i}")
                    self.units.append(n)
                else:
                    leave(self.resources[n.what], n.event)
            elif n.kind == GETS and come:
                self.note(f"<b{n.what}={n.event.value.key}:{n.event.value.handle}")
            elif FILLS <= n.kind <= GETS and drop:
                n.event.cancel()

    def is_plain(self, j):
        n = self.nodes[j]
        if n.kind == GETS:
            return not n.event.processed
        return all(m.kind not in (UNITS, GETS) for m in self.nodes[n.first:j + 1])

    def give_last(self):
        unit = self.units.pop()
        self.note(f"-k{unit.what}0=0")
        self.resources[unit.what].release(unit.event)

    def run(self):
        target = self.step(9, 0)
        while target is not None:
            try:
                yield target
                cause, lost = 9, 0
            except simpy.Interrupt as interrupt:
                cause, lost = interrupt.cause, 0
                if isinstance(cause, Preempted):
                    cause, lost = (self.processes.index(cause.by) + self.wakes + 1) % 4, 2
            target = self.step(cause, lost)
        return 0

    def step(self, cause, lost):
        """What the process does when it is woken. Returns the event that it waits for next."""
        pick, mode = self.pick, self.mode
        if mode:
            self.wakes += 1
            self.note(f"&{mode + lost}{cause}={self.bits()}")
            self.note(f"|0{self.tank.level}={self.state()}")
        told, back = mode == 1 and cause == 9, mode == 2
        self.mode = 1
        if mode == 1 and cause != 9:
            bare = len(self.nodes) == 1 and self.nodes[0].kind == UNITS
            if cause == 0:
                k, drop = pick(len(self.nodes) + 1), pick(2) == 0
                if bare:
                    k = len(self.nodes)
                self.settle(self.nodes, k, False, drop)
                if k < len(self.nodes):
                    self.kept.append(self.part(k))
            elif cause == 2 and not bare:
                self.mode = 2
                return self.env.timeout(pick(3))
            else:
                back = True
                if cause == 3:
                    j = pick(len(self.nodes))
                    if j + 1 < len(self.nodes):
                        self.note(f"/03={j}")
                        self.settle(self.nodes, j, False, pick(2) == 0)
                        self.nodes = self.part(j)
        while True:
            if back:
                if not self.nodes[-1].event.processed:
                    return self.nodes[-1].event
                self.note(f"/00={self.bits()}")
                told = True
            if told:
                j, drop = pick(len(self.nodes)), pick(2) == 0
                if j + 1 < len(self.nodes) and self.nodes[j].kind >= ANY and not self.nodes[j].event.processed:
                    self.note(f"/01={j}")
                    self.settle(self.nodes, j, True, drop)
                    self.nodes = self.part(j)
                    return self.nodes[-1].event
                k = pick(len(self.nodes) + 1)
                if k < len(self.nodes) and not self.is_plain(k):
                    k = len(self.nodes)
                self.settle(self.nodes, k, True, drop)
                if k < len(self.nodes):
                    self.kept.append(self.part(k))
            told = back = False
            self.nodes = []
            while self.left > 0 and not back:
                self.left -= 1
                op = pick(12)
                if op < 2:
                    self.nodes.append(Node(TIMES, 0, 0, self.env.timeout(pick(3))))
                    return self.nodes[-1].event
                if op == 2:
                    signal, value = self.signals[pick(3)], pick(4)
                    if not signal.triggered:
                        signal.succeed(value)
                elif op == 3:
                    target, cause = pick(self.others), pick(4)
                    if target != self.pid and self.processes[target].is_alive:
                        self.processes[target].interrupt(cause)
                elif op < 6:
                    if self.units:
                        self.give_last()
                elif op == 6:
                    if self.kept:
                        self.nodes = self.kept.pop()
                        back = True
                else:
                    if op == 7:
                        self.nodes.append(self.leaf(0))
                    else:
                        self.grow(pick(3))
                    return self.nodes[-1].event
            if not back:
                break
        for tree in self.kept:
            self.settle(tree, len(tree), False, False)
        while self.units:
            self.give_last()
        return None


def run(capacities, programs):
    env = simpy.Environment()
    resources = [CLASSES[i](env, capacity=units) for i, units in enumerate(capacities)]
    signals = [env.event() for _ in range(3)]
    tank = simpy.Container(env, capacity=5, init=TANK_LEVEL)
    stores = [kind(env, room) for room in (2, 8) for kind in (simpy.Store, simpy.FilterStore, simpy.PriorityStore)]
    processes = []
    log = []

    def runner(pid, program):
        held = {}
        for at, code in enumerate(program):
            kind, r, duration = code % RANKED // 100 * 100, code // 10 % 10, code % 10
            rank = code // RANKED - 1

            def note(what):
                log.append(f" p{pid}.{at}{what}@{float(env.now)}")

            struck = None

            def ask_for(resource):
                if rank < 0:
                    return resources[resource].request()
                return resources[resource].request(priority=rank // 2, preempt=rank % 2 == 0)

            def hit(interrupt):
                """Notes an interrupt or a preemption. Returns the cause, or for a preemption the
                number that stands for one, after giving the lost unit back if that is 0 or 3."""
                cause = interrupt.cause
                if not isinstance(cause, Preempted):
                    note(f"!{cause}")
                    return cause
                by, lost = processes.index(cause.by), resources.index(cause.resource)
                note(f"#r{lost}<p{by}={int(cause.usage_since)}")
                choice = (at + by) % 4
                if choice in (0, 3) and lost in held:
                    note(f"-r{lost}")
                    resources[lost].release(held.pop(lost))
                return choice

            def wait(event):
                """Yields `event`, again after an interrupt with an odd cause. Returns its
                value, or None after an interrupt with an even cause."""
                nonlocal struck
                while True:
                    try:
                        return (yield event)
                    except simpy.Interrupt as interrupt:
                        struck = hit(interrupt)
                        if struck % 2 == 0:
                            return None

            def give_up(request, by_cancel):
                """Leaves the `with` block of the request, or only cancels it. If it is too late
                for that, waits for the unit and gives it back."""
                if not by_cancel:
                    leave(resources[r], request)
                    return
                request.cancel()
                if request.processed:
                    # Granted in a condition, without the process knowing.
                    resources[r].release(request)
                elif request.triggered and request not in resources[r].users:
                    # Its unit was taken away before the grant was processed. There is nothing to
                    # wait for.
                    return
                while request.triggered and not request.processed:
                    try:
                        yield request
                        note(f"^r{r}")
                        resources[r].release(request)
                    except simpy.Interrupt as interrupt:
                        hit(interrupt)

            def note_result(which, ask):
                if isinstance(ask, simpy.resources.store.StorePut):
                    note(f">b{which}={len(stores[which].items)}")
                else:
                    note(f"<b{which}={ask.value.key}:{ask.value.handle}")

            if code % DEALS >= STORE_WAIT:
                form, deal = kind % DEALS, code // DEALS
                first = ask_store(stores[r], deal)
                if form == STORE_WAIT:
                    asks, awaited = [(r, first)], first
                elif form == STORE_RACE:
                    asks, awaited = [(r, first)], First(env, [first, env.timeout(duration)])
                elif form == STORE_EITHER:
                    limit = env.timeout(duration % 4)
                    asks, awaited = [(r, first)], first | limit
                else:
                    other, deal = second_of(code)
                    limit = ask_store(stores[other], deal)
                    asks = [(r, first), (other, limit)]
                    awaited = first & limit if duration % 3 == 0 else first | limit
                result = yield from wait(awaited)
                if struck is not None and struck % 2 == 0:
                    # Served or not, nobody hears of them any more.
                    if struck == 2:
                        for _, ask in asks:
                            ask.cancel()
                elif form == STORE_WAIT or result is first:
                    note_result(r, first)
                elif form == STORE_RACE:
                    note(f"~b{r}")
                    first.cancel()
                    while first.triggered and not first.processed:
                        try:
                            yield first
                            note(f"^b{r}")
                            note_result(r, first)
                        except simpy.Interrupt as interrupt:
                            hit(interrupt)
                else:
                    note(f"?{(first in result) + 2 * (limit in result)}")
                    for which, ask in asks:
                        if ask in result:
                            note_result(which, ask)
                        elif duration < 4 if form == STORE_EITHER else duration % 3 == 1:
                            ask.cancel()
            elif kind == HOLD:
                if (yield from wait(env.timeout(duration, "over"))):
                    note("=")
            elif kind == REQUEST:
                request = ask_for(r)
                yield from wait(request)
                # A grant has no value. An interrupt gets here only before the grant does.
                if request.processed:
                    held[r] = request
                    note(f"+r{r}")
                else:
                    yield from give_up(request, struck == 2)
            elif kind == RACE:
                request = ask_for(r)
                winner = yield from wait(First(env, [request, env.timeout(duration % 4)]))
                if winner is request:
                    held[r] = request
                    note(f"+r{r}")
                elif winner is None:
                    yield from give_up(request, struck == 2)
                else:
                    note(f"~r{r}")
                    yield from give_up(request, duration >= 4)
            elif kind == FIRE:
                if not signals[r].triggered:
                    signals[r].succeed(duration)
            elif kind == WAIT:
                yield from wait(signals[r])
                if signals[r].processed:
                    note(f"*s{r}={signals[r].value}")
            elif kind == AWAIT:
                if r != pid:
                    yield from wait(processes[r])
                    if processes[r].processed:
                        note(f"%p{r}={processes[r].value}")
            elif kind == EITHER:
                request, limit = ask_for(r), env.timeout(duration % 4)
                result = yield from wait(request | limit)
                if result is None:
                    yield from give_up(request, struck == 2)
                else:
                    note(f"?{(request in result) + 2 * (limit in result)}")
                    if request in result:
                        held[r] = request
                    else:
                        yield from give_up(request, duration >= 4)
            elif kind == BOTH:
                members = [signals[r], env.timeout(duration % 4)]
                inner = condition = members[0] & members[1]
                if duration >= 4:
                    members.append(env.timeout(3))
                    condition = inner | members[2]
                result = yield from wait(condition)
                if result is not None:
                    note(f"?{sum(1 << i for i, event in enumerate(members) if event in result)}")
                    if duration == 7 and not inner.processed:
                        if (yield from wait(inner)) is not None:
                            note("?9")
            elif kind == PAIR:
                pair = [ask_for(r), ask_for(partner(r))]
                result = yield from wait(pair[0] & pair[1])
                if result is None:
                    leave(resources[r], pair[0])
                    leave(resources[partner(r)], pair[1])
                else:
                    note(f"?{(pair[0] in result) + 2 * (pair[1] in result)}")
                    held[r], held[partner(r)] = pair
            elif kind in (FILL, DRAW, FILL_RACE, DRAW_RACE, FILL_EITHER, DRAW_EITHER):
                fills = kind in (FILL, FILL_RACE, FILL_EITHER)
                timed = kind not in (FILL, DRAW)
                # The order matters if the time limit ends at the instant of the operation.
                if timed and duration >= 4:
                    limit = env.timeout(duration % 4)
                operation = tank.put(r) if fills else tank.get(r)
                if timed and duration < 4:
                    limit = env.timeout(duration)
                if not timed:
                    yield from wait(operation)
                    happened = operation.processed
                elif kind in (FILL_RACE, DRAW_RACE):
                    winner = yield from wait(First(env, [operation, limit]))
                    happened = winner is operation
                else:
                    result = yield from wait(operation | limit)
                    if result is not None:
                        note(f"?c{(operation in result) + 2 * (limit in result)}={tank.level}")
                        if operation not in result:
                            operation.cancel()
                    elif struck == 2:
                        operation.cancel()
                    continue
                if happened:
                    note(f"{'+' if fills else '-'}c{r}={tank.level}")
                elif struck is not None and struck % 2 == 0:
                    if struck == 2:
                        operation.cancel()
                else:
                    note(f"~c{r}={tank.level}")
                    operation.cancel()
                    while operation.triggered and not operation.processed:
                        try:
                            yield operation
                            note(f"^c{r}={tank.level}")
                        except simpy.Interrupt as interrupt:
                            hit(interrupt)
            elif kind == SWAP:
                pair = [tank.put(r), tank.get(duration)]
                result = yield from wait(pair[0] & pair[1])
                if result is not None:
                    note(f"?c{(pair[0] in result) + 2 * (pair[1] in result)}={tank.level}")
                elif struck == 2:
                    for operation in pair:
                        operation.cancel()
            elif kind == INTERRUPT:
                if r != pid and processes[r].is_alive:
                    processes[r].interrupt(duration)
            elif r in held:
                note(f"-r{r}")
                resources[r].release(held.pop(r))
        return len(program) % 10

    world = env, resources, signals, tank, stores, processes, log
    for pid, program in enumerate(programs):
        if program[0] % DEALS >= KNOT and len(program) == 1:
            body = Knot(world, pid, program[0], len(programs) - 1).run()
        else:
            body = runner(pid, program)
        processes.append(env.process(body))
    env.run()
    return "".join(log) + (f" c={tank.level}" if tank.level != TANK_LEVEL else "")


NAMES = {HOLD: "hold {d}", REQUEST: "request r{r}", RELEASE: "release r{r}", RACE: "race r{r} against {d}",
         INTERRUPT: "interrupt p{r} with {d}", FIRE: "fire s{r} with {d}", WAIT: "wait s{r}", AWAIT: "await p{r}",
         EITHER: "either r{r} or {d}", BOTH: "both s{r} and {d}", PAIR: "pair r{r} and the next",
         FILL: "fill {r}", DRAW: "draw {r}", FILL_RACE: "race fill {r} against {d}", DRAW_RACE: "race draw {r} against {d}",
         FILL_EITHER: "either fill {r} or {d}", DRAW_EITHER: "either draw {r} or {d}", SWAP: "fill {r} and draw {d}"}


def describe_ask(r, deal):
    what = deal // 10
    return [f"get from b{r}", f"get key {what} from b{r}", f"get keys {what // 10}-{what % 10} from b{r}",
            f"get item {what} from b{r}", f"put item {what // 10} key {what % 10} into b{r}"][deal % 10]


def describe(code):
    if code % DEALS >= KNOT:
        return f"knots with seed {code // DEALS}, {code % 100} times"
    form, r, d = code % DEALS // 100 * 100, code // 10 % 10, code % 10
    if form < STORE_WAIT:
        text, rank = NAMES[form].format(r=r, d=d), code // RANKED - 1
        return text if rank < 0 else f"{text} (priority {rank // 2}{'' if rank % 2 else ', preempt'})"
    loser = "leave" if (d % 3 == 2 if form == STORE_PAIR else d >= 4) else "cancel"
    return describe_ask(r, code // DEALS) + {STORE_WAIT: "", STORE_RACE: f" against {d}", STORE_EITHER: f" or {d % 4} ({loser})",
                  STORE_PAIR: f" {'or' if d % 3 else 'and'} {describe_ask(*second_of(code))}" + (f" ({loser})" if d % 3 else "")}[form]


def show(seed):
    capacities, programs = generate(seed)
    print("capacities:", *(f"r{r}={units}" for r, units in enumerate(capacities)))
    for pid, program in enumerate(programs):
        print(f"p{pid}:", ", ".join(describe(code) for code in program))


if __name__ == "__main__":
    if sys.argv[1] == "show":
        show(int(sys.argv[2]))
    else:
        first, count = int(sys.argv[1]), int(sys.argv[2])
        for seed in range(first, first + count):
            print(f"{seed}{run(*generate(seed))}")
