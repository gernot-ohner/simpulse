# Raise if Event.trigger() is called on a triggered event

Patch: `patches/0004-trigger-twice.patch`. Nothing has been posted.

## Issue text

**Title:** Event.trigger() on a triggered event breaks the simulation later

`Event.succeed()` and `Event.fail()` raise a `RuntimeError` if the event has already been triggered. `Event.trigger()` does not check this. It overwrites the value and schedules the event a second time. When the event is processed for the second time, `run()` fails with a `TypeError` that does not point to the wrong call.

```python
import simpy

env = simpy.Environment()
source, event = env.event(), env.event()
source.succeed('new')
event.succeed('old')
try:
    event.trigger(source)
except RuntimeError as error:
    print('trigger() raised:', 'has already been triggered' in str(error))
try:
    env.run()
except TypeError as error:
    print('run() raised TypeError:', error)
print('value:', event.value)
```

Output with SimPy 4.1.2 (Python 3.11):

```
run() raised TypeError: 'NoneType' object is not iterable
value: new
```

Expected: `trigger()` raises `RuntimeError: ... has already been triggered`.

## Merge request text

**Title:** Raise if Event.trigger() is called on a triggered event

`Event.trigger()` makes the same check as `succeed()` and `fail()`.

Two events that both have `other.trigger` as a callback now fail at the second call. Before, they failed when `other` was processed for the second time, or not at all if the simulation stopped before that.

**Alternative rejected.** Ignoring the second call would allow such chains, but would differ from `succeed()` and `fail()`.

**Tests.** One new test for the normal use of `trigger()`, and one for all three methods on a triggered event. The latter fails for `trigger` without the change.

Output of the script above with this change:

```
trigger() raised: True
value: old
```
