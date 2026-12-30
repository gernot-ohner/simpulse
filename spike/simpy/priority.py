"""Behavioural checks of SimPy's urgent/normal event priority."""
import simpy

# (a) An interrupt issued at time 10 beats the victim's own timeout at time 10,
#     although the timeout was scheduled long before the interrupt.
log = []
env = simpy.Environment()

def attacker(env):
    yield env.timeout(10)
    victim_proc.interrupt("stop")
    log.append(("attacker interrupts", env.now))

def victim(env):
    try:
        yield env.timeout(10)
        log.append(("victim finished its hold", env.now))
    except simpy.Interrupt:
        log.append(("victim interrupted", env.now))

attacker_proc = env.process(attacker(env))   # its timeout gets the smaller event id
victim_proc = env.process(victim(env))
env.run()
print("(a)", log)
assert log == [("attacker interrupts", 10), ("victim interrupted", 10)]

# (b) run(until=10) stops before ordinary events at time 10.
log = []
env = simpy.Environment()
def at(env, t):
    yield env.timeout(t)
    log.append(t)
for t in (9, 10, 11):
    env.process(at(env, t))
env.run(until=10)
print("(b) executed by run(until=10):", log, "now =", env.now)
assert log == [9] and env.now == 10

# (c) A process created at time 5 starts before an ordinary event at time 5
#     that was scheduled earlier.
log = []
env = simpy.Environment()
def child(env):
    log.append("child started")
    yield env.timeout(0)
def parent(env):
    yield env.timeout(5)
    env.process(child(env))
    log.append("parent continues")
def other(env):
    yield env.timeout(5)
    log.append("other event at 5")
env.process(parent(env))
env.process(other(env))
env.run()
print("(c)", log)
assert log == ["parent continues", "child started", "other event at 5"]
print("all priority checks passed on simpy", simpy.__version__)
