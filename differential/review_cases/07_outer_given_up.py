"""A deliberate difference (docs/m3-design.md, sections 2 and 6). A process waits for
`outer = inner | timeout(2)`, is interrupted at 1 and goes back to `inner` alone, which is due at 3.
SimPy has no way to give `outer` up: it is processed at 2 and kills `inner` (rule 5.11), so the process
waits for ever. simpulse does the same, unless the process calls `sim.cancel(outer)`, a call that SimPy
does not have. Then nothing happens to `inner`, and the process is resumed at 3. In the second run
`outer` is taken out of the callback lists by hand, which is what trees.py does wherever its simpulse
side cancels. Found by the models of trees.py with flags 10 and seeds 1570, 2093, 2169, 3010 and 5994.

events.py:544-548, events.py:571

Prints: outer kept: waits for ever
        outer given up: 2:1.0@3.0"""
import simpy


def run(give_up):
    env = simpy.Environment()
    log = []

    def p():
        inner = env.all_of([env.timeout(3)])
        limit = env.timeout(2)
        outer = inner | limit
        try:
            yield outer
        except simpy.Interrupt:
            if give_up:
                for event in (inner, limit):
                    event.callbacks.remove(outer._check)
        yield inner
        log.append(f"2:1.0@{float(env.now)}")

    def strike(victim):
        yield env.timeout(1)
        victim.interrupt()

    env.process(strike(env.process(p())))
    env.run()
    return " ".join(log) or "waits for ever"


print("outer kept:", run(False))
print("outer given up:", run(True))
