"""Runs random models on two SimPy source trees and compares the order of their events.

    python fuzz.py <4.1.2>/src <patched>/src [models]

Each model has 3 to 8 processes that use one resource, with whole-number times so that ties are
common. They give up after a patience, with `with` or with cancel(), interrupt each other, and sometimes
end without a release. A model is marked when, on the first tree, it cancels a pending request at the
head of its queue ("head-cancel"), cancels a pending request twice ("cancel-twice"), puts more than the
capacity into a Container ("large-put"), or finds a victim of a preemption that cannot be interrupted
("refused"). The summary counts, per resource and mark, the models whose event order differs, and the
models in which time passes while the request at the head of a queue could be served ("stalled").
"""
import collections
import json
import random
import subprocess
import sys

KINDS = ("Resource", "PriorityResource", "PreemptiveResource", "Container", "Store", "PriorityStore", "FilterStore")


def child(src, models):
    # Unhandled exceptions of generators that are garbage-collected would only clutter the output.
    sys.unraisablehook = lambda _: None
    sys.path.insert(0, src)
    import simpy
    from simpy.resources import base

    assert simpy.__file__.startswith(src), simpy.__file__
    marks, current = set(), [None]

    def spy(cls, queue_name):
        original = cls.cancel

        def cancel(self):
            queue = getattr(self.resource, queue_name)
            # Generators of an earlier model may be cleaned up while this one runs.
            if self.env is current[0] and not self.triggered and queue and queue[0] is self:
                marks.add("head-cancel")
            if self.env is current[0] and not self.triggered and self not in queue:
                marks.add("cancel-twice")
            original(self)

        cls.cancel = cancel

    spy(base.Put, "put_queue")
    spy(base.Get, "get_queue")

    preemptive_put = simpy.PreemptiveResource._do_put

    def do_put(self, event):
        if len(self.users) >= self.capacity and event.preempt:
            victim = max(self.users, key=lambda e: e.key)
            if victim.key > event.key and (not victim.proc.is_alive or victim.proc is self._env.active_process):
                marks.add("refused")
        return preemptive_put(self, event)

    simpy.PreemptiveResource._do_put = do_put

    def model(seed):
        rng = random.Random(seed)
        kind = KINDS[seed % len(KINDS)]
        env, trace = simpy.Environment(), []
        names = {}
        schedule = env.schedule

        def traced(event, *args, **kwargs):
            schedule(event, *args, **kwargs)
            owner = getattr(event, "proc", None) or env.active_process
            trace.append((env.now, type(event).__name__, names.get(owner)))

        env.schedule = traced
        if kind == "Container":
            res = simpy.Container(env, capacity=rng.randint(3, 8), init=rng.randint(0, 3))
        elif kind.endswith("Store"):
            res = getattr(simpy, kind)(env, capacity=rng.randint(1, 3))
        else:
            res = getattr(simpy, kind)(env, capacity=rng.randint(1, 2))

        def ask():
            if kind == "Container":
                method, amount = res.put if rng.random() < 0.5 else res.get, rng.randint(1, 5)
                if method == res.put and amount > res.capacity:
                    marks.add("large-put")
                return method(amount)
            if kind == "FilterStore":
                parity = rng.randint(0, 1)
                return res.put(rng.randint(0, 9)) if rng.random() < 0.5 else res.get(lambda item: item % 2 == parity)
            if kind.endswith("Store"):
                return res.put(rng.randint(0, 9)) if rng.random() < 0.5 else res.get()
            if kind == "Resource":
                return res.request()
            return res.request(priority=rng.randint(0, 3), preempt=rng.random() < 0.6)

        def worker(name):
            for _ in range(rng.randint(1, 4)):
                req = None
                try:
                    yield env.timeout(rng.randint(0, 3))
                    how = rng.random()
                    if how < 0.6:
                        with ask() as req:
                            got = yield req | env.timeout(rng.randint(0, 4))
                            trace.append((env.now, name, req in got))
                            if req in got:
                                yield env.timeout(rng.randint(0, 3))
                    else:
                        req = ask()
                        got = yield req | env.timeout(rng.randint(0, 4))
                        trace.append((env.now, name, req in got))
                        if req not in got:
                            req.cancel()
                        elif hasattr(res, "release"):
                            yield env.timeout(rng.randint(0, 3))
                            if rng.random() < 0.8:
                                res.release(req)
                except simpy.Interrupt:
                    trace.append((env.now, name, "interrupted"))
                    if req is not None:
                        req.cancel()
                        if hasattr(res, "release"):
                            res.release(req)

        def meddler(victims):
            for _ in range(rng.randint(0, 2)):
                yield env.timeout(rng.randint(1, 5))
                victim = rng.choice(victims)
                if victim.is_alive:
                    victim.interrupt()

        processes = []
        for i in range(rng.randint(3, 8)):
            processes.append(env.process(worker(f"p{i}")))
            names[processes[-1]] = f"p{i}"
        env.process(meddler(processes))
        marks.clear()
        current[0] = env
        stalled = False

        def head_could_be_served():
            if kind == "Container":
                return bool(res.get_queue and res.get_queue[0].amount <= res.level) or bool(
                    res.put_queue and res.put_queue[0].amount <= res.capacity - res.level)
            if kind.endswith("Resource"):
                return bool(res.queue) and (res.count < res.capacity or (
                    kind == "PreemptiveResource" and res.queue[0].preempt
                    and max(user.key for user in res.users) > res.queue[0].key))
            if kind == "FilterStore":
                return False
            return bool(res.get_queue and res.items) or bool(res.put_queue and len(res.items) < res.capacity)

        step = env.step

        def checked():
            nonlocal stalled
            if env.peek() > env.now and head_could_be_served():
                stalled = True
            step()

        env.step = checked
        try:
            env.run()
        except Exception as error:  # noqa: BLE001
            trace.append((env.now, "raised", type(error).__name__))
        return [kind, sorted(marks), stalled, trace]

    for seed in range(models):
        print(json.dumps(model(seed)))


def main():
    old, new = sys.argv[1:3]
    models = sys.argv[3] if len(sys.argv) > 3 else "70000"
    runs = [subprocess.Popen([sys.executable, "-I", "-B", __file__, "--child", src, models], stdout=subprocess.PIPE, text=True)
            for src in (old, new)]
    count = collections.defaultdict(collections.Counter)
    for before, after in zip(*(run.stdout for run in runs)):
        (kind, marks, stalled_old, old_trace), (_, _, stalled_new, new_trace) = json.loads(before), json.loads(after)
        row = count[kind, "+".join(marks) or "unmarked"]
        row["models"] += 1
        row["differ"] += old_trace != new_trace
        row["stalled before"] += stalled_old
        row["stalled after"] += stalled_new
    assert [run.wait() for run in runs] == [0, 0]
    columns = ("models", "differ", "stalled before", "stalled after")
    print(f"{'resource':20}{'mark':42}" + "".join(f"{c:>16}" for c in columns))
    for (kind, marks), row in sorted(count.items()):
        print(f"{kind:20}{marks:42}" + "".join(f"{row[c]:16}" for c in columns))


if sys.argv[1] == "--child":
    child(sys.argv[2], int(sys.argv[3]))
else:
    main()
