"""The canonical log shared by the cases.

Every line reads `time actor what detail`. Lines of the actor `env` come from SimPy's schedule,
a heap of (time, priority, eid, event) that hands out eids from 0 in the order of scheduling:

    0.0 env schedule at=5.0 prio=1 eid=3 Timeout[a]    an event is put on the schedule
    5.0 env process prio=1 eid=3 Timeout[a]            it is taken off, and its callbacks run

What follows a `process` line, up to the next one, happens inside that event. The label in brackets
is the name of the process that made the event, or a name given with `log.name`. `Event[stop]` is
the event that `run(until=<number>)` makes to stop itself.
"""
import re

from simpy.events import ConditionValue, Event, Initialize, Interruption, Process


def label(thing):
    if isinstance(thing, Process):
        return getattr(thing, "label", None) or thing.name
    return getattr(thing, "label", None) or (label(thing.owner) if getattr(thing, "owner", None) else "-")


def text(value):
    """A value as it appears in the log: no addresses, events by type and label."""
    if isinstance(value, ConditionValue):
        return "{" + ", ".join(f"{label(e)}={text(v)}" for e, v in value.items()) + "}"
    if isinstance(value, Event):
        return f"{type(value).__name__}[{label(value)}]"
    if isinstance(value, BaseException):
        return f"{type(value).__name__}({', '.join(text(a) for a in value.args)})"
    if isinstance(value, str):
        return re.sub(r" object at 0x[0-9a-f]+", "", value)
    return repr(value)


class Trace:
    def __init__(self, env):
        self.env, self.lines = env, []
        self._schedule, self._step = env.schedule, env.step
        env.schedule, env.step = self._traced_schedule, self._traced_step

    def __call__(self, actor, what, *details):
        self.lines.append(" ".join([repr(float(self.env.now)), actor, what, *map(text, details)]))

    def name(self, event, label):
        event.label = label
        return event

    def run(self, until=None):
        """env.run, with its result or its exception in the log."""
        try:
            self("main", "run-returned", self.env.run(until))
        except Exception as exc:
            self("main", "run-raised", exc)

    def show(self):
        for line in self.lines:
            # Kernel lines keep the event until now, because a label is often given after scheduling.
            print(line if isinstance(line, str) else line[0] + text(line[1]))

    def _traced_schedule(self, event, *args, **kwargs):
        self._schedule(event, *args, **kwargs)
        at, prio, eid, _ = max((e for e in self.env._queue if e[3] is event), key=lambda e: e[2])
        if isinstance(event, Initialize):
            event.owner = event.callbacks[0].__self__
        elif isinstance(event, Interruption):
            event.owner = event.process
        elif type(event) is Event and prio == 0:
            event.label = "stop"
        elif not hasattr(event, "owner"):
            event.owner = getattr(event, "proc", self.env.active_process)
        now = repr(float(self.env.now))
        self.lines.append((f"{now} env schedule at={float(at)!r} prio={prio} eid={eid} ", event))

    def _traced_step(self):
        if self.env._queue:
            at, prio, eid, event = self.env._queue[0]
            self.lines.append((f"{float(at)!r} env process prio={prio} eid={eid} ", event))
        self._step()
