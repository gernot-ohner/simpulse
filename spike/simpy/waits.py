"""Behavioural checks of SimPy's waits: withdrawn requests, interrupts, events, conditions.

docs/m3-design.md refers to these by letter. Each check asserts what it prints.
"""
import simpy


def show(letter, log):
    print(f"({letter})", log)


# (a) Leaving the `with` block of a request that is still queued makes a Release event, and
#     that event serves the queue once. `cancel()` alone makes none. The two differ if a
#     unit comes back in the same instant after the withdrawal: with the extra event the
#     next in line is granted it earlier, here before the last zero hold of a bystander.
def withdrawal(leave):
    log = []
    env = simpy.Environment()
    res = simpy.Resource(env, capacity=1)
    held = res.request()

    def quitter():
        req = res.request()
        yield env.timeout(5)
        leave(res, req)

    def bystander():
        for delay in (5, 0, 0):
            yield env.timeout(delay)
        log.append("bystander")

    def holder():
        yield env.timeout(5)
        res.release(held)

    def waiter():
        yield res.request()
        log.append("waiter served")

    for p in (quitter, bystander, holder, waiter):
        env.process(p())
    env.run()
    return log


def leave_with(res, req):
    req.cancel()
    res.release(req)


print("(a) leaving `with`:", withdrawal(leave_with))
print("(a) cancel() only: ", withdrawal(lambda res, req: req.cancel()))
assert withdrawal(leave_with) == ["waiter served", "bystander"]
assert withdrawal(lambda res, req: req.cancel()) == ["bystander", "waiter served"]


# (b) cancel() of a request that is granted, but whose event is not processed yet, does
#     nothing: the unit stays out. Leaving `with` gives it back.
for name, leave in (("cancel() only", lambda res, req: req.cancel()), ("leaving `with`", leave_with)):
    env = simpy.Environment()
    res = simpy.Resource(env, capacity=1)
    req = res.request()
    assert req.triggered and not req.processed
    leave(res, req)
    print(f"(b) {name}: units out", res.count)
    assert res.count == (1 if name.startswith("cancel") else 0)

# (c) An interrupted process stays in the queue of a resource, and may wait for the same
#     request again. If it never does, the unit it is granted stays out for good.
for again in (True, False):
    log = []
    env = simpy.Environment()
    res = simpy.Resource(env, capacity=1)

    def holder():
        with res.request() as req:
            yield req
            yield env.timeout(5)

    def target():
        req = res.request()
        try:
            yield req
        except simpy.Interrupt as i:
            log.append(("interrupted", i.cause, env.now))
            if again:
                yield req
                log.append(("granted", env.now))
                res.release(req)

    env.process(holder())
    p = env.process(target())

    def attacker():
        yield env.timeout(2)
        p.interrupt(7)

    env.process(attacker())
    env.run()
    show("c", log + [("units out", res.count)])
    assert res.count == (0 if again else 1)

# (d) A hold left behind by an interrupt still happens: it moves the clock at the end of the
#     run. A process may go back to it, and one that goes back after it has happened goes on
#     at once, without an event.
log = []
env = simpy.Environment()


def sleeper():
    t = env.timeout(10)
    try:
        yield t
    except simpy.Interrupt:
        log.append(("interrupted", env.now))
    yield t
    log.append(("woken", env.now))
    before = next(env._eid)
    yield t
    after = next(env._eid)
    log.append(("no event between", after - before == 1))


p = env.process(sleeper())


def attacker2():
    yield env.timeout(4)
    p.interrupt()


env.process(attacker2())
env.run()
show("d", log)
assert log == [("interrupted", 4), ("woken", 10), ("no event between", True)]

# (e) Interrupts: two at once are delivered in order; the second is dropped if the first
#     ends the process; a dead process and the running one cannot be interrupted.
log = []
env = simpy.Environment()


def twice(ends):
    for _ in range(2):
        try:
            yield env.timeout(100)
        except simpy.Interrupt as i:
            log.append((ends, i.cause, env.now))
            if ends:
                return


tough, frail = env.process(twice(False)), env.process(twice(True))


def attacker3():
    yield env.timeout(1)
    for p in (tough, frail):
        p.interrupt(1)
        p.interrupt(2)
    yield env.timeout(1)
    for p in (frail, env.active_process):
        try:
            p.interrupt(3)
        except RuntimeError as e:
            log.append(str(e).split(">")[-1].strip())


env.process(attacker3())
env.run()
show("e", log)
assert log == [
    (False, 1, 1), (False, 2, 1), (True, 1, 1),
    "has terminated and cannot be interrupted.",
    "A process is not allowed to interrupt itself.",
]

# (f) An event wakes all its waiters in one go, in the order in which they began to wait.
#     Nothing comes between them, not even an urgent event that the first of them causes.
log = []
env = simpy.Environment()
bell = env.event()


def child():
    log.append("child starts")
    yield env.timeout(0)


def waiter(name):
    yield bell
    log.append(name)
    if name == "first":
        env.process(child())


env.process(waiter("first"))
env.process(waiter("second"))


def ringer():
    yield env.timeout(1)
    bell.succeed()


env.process(ringer())
env.run()
show("f", log)
assert log == ["first", "second", "child starts"]

# (g) A process that waits for an event that is over goes on at once, before anything else.
log = []
env = simpy.Environment()
bell = env.event()
bell.succeed(3)


def late():
    yield env.timeout(1)
    env.process(child())
    value = yield bell
    log.append(("late", value))


env.process(late())
env.run()
show("g", log)
assert log == [("late", 3), "child starts"]
try:
    bell.succeed()
    raise AssertionError("a second succeed() was accepted")
except RuntimeError as e:
    print("(g) firing twice:", str(e).split(">")[-1].strip())

# (h) A condition is an event of its own: it happens one event after the one that meets it.
#     What happens in between counts as well. It withdraws nothing.
log = []
env = simpy.Environment()
res = simpy.Resource(env, capacity=1)


def racer():
    first, second, third = env.timeout(1, "a"), env.timeout(1, "b"), env.timeout(2, "c")
    got = yield first | second | third
    log.append((env.now, list(got.values())))
    yield third
    log.append((env.now, "third"))


env.process(racer())
env.run()
show("h", log)
assert log == [(1, ["a", "b"]), (2, "third")]

# (i) A process is an event: it happens when the process returns, as a normal event, and
#     whoever waits for a process that is long gone goes on at once.
log = []
env = simpy.Environment()


def worker():
    yield env.timeout(2)
    env.process(child())
    return 42


def boss(w, delay):
    yield env.timeout(delay)
    log.append((delay, (yield w), env.now))


w = env.process(worker())
env.process(boss(w, 0))
env.process(boss(w, 5))
env.run()
show("i", log)
assert log == ["child starts", (0, 42, 2), (5, 42, 5)]
print("all wait checks passed on simpy", simpy.__version__)
