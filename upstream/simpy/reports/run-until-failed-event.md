# Treat failed until events of run() like successful ones

Patch: `patches/0003-run-until-failed-event.patch`. Nothing has been posted.

## Issue text

**Title:** run(until=event) loses waiting processes and is inconsistent if the event fails

!31 fixed #168 for events that succeed: processes that wait for the *until* event are resumed when the simulation is. If the event fails, there are still three problems:

1. Processes that started to wait for the event after the call of `run()` are never resumed.
2. If nobody handles the failure, the first `run(until=event)` raises the exception. The same call again *returns* the exception object.
3. If a process has handled the failure, `run(until=event)` raises the exception anyway. A plain `run()` does not raise it.

```python
import simpy

def failing(env):
    yield env.timeout(1)
    raise ValueError('spam')

def waiter(env, proc):
    yield env.timeout(0.5)
    try:
        yield proc
    except ValueError:
        print('waiter: resumed at', env.now)

def run(env, until=None):
    try:
        print('run() returned', repr(env.run(until)))
    except ValueError as error:
        print('run() raised', repr(error))

print('1. a waiter that attached after the call of run()')
env = simpy.Environment()
proc = env.process(failing(env))
env.process(waiter(env, proc))
run(env, until=proc)
run(env)

print('2. the same call twice, nobody handles the failure')
env = simpy.Environment()
proc = env.process(failing(env))
run(env, until=proc)
run(env, until=proc)

print('3. a waiter that attached before the call handles the failure')
env = simpy.Environment()
proc = env.process(failing(env))
env.process(waiter(env, proc))
run(env, until=0.75)
run(env, until=proc)
```

Output with SimPy 4.1.2 (Python 3.11):

```
1. a waiter that attached after the call of run()
run() raised ValueError('spam')
run() returned None
2. the same call twice, nobody handles the failure
run() raised ValueError('spam')
run() returned ValueError('spam')
3. a waiter that attached before the call handles the failure
run() returned None
waiter: resumed at 1
run() raised ValueError('spam')
```

Expected: 1. The waiter is resumed by the second `run()`. 2. Both calls raise. 3. `run()` does not raise.

## Merge request text

**Title:** Treat failed until events of run() like successful ones

`run(until=event)` follows the rule that `step()` has for all failed events: the exception is raised unless the event was defused.

- `step()` keeps the callbacks behind `StopSimulation.callback` and schedules the event again if the event failed, as !31 does for a successful event. If there are no such callbacks, the event is not scheduled again. Otherwise `step()` would raise the exception a second time when the simulation is resumed.
- `StopSimulation.callback()` stops the simulation normally if the failed event was defused. `run()` then returns the value of the event, which is the exception.
- `run()` raises the exception of an event that failed before the call, unless it was defused.

As in !31, the simulation stops when the event is triggered. A process that started to wait after the call of `run()` has not seen the event at that point, so `run()` raises even if that process handles the failure after the simulation is resumed.

**Behaviour change.** `run(until=process)` no longer raises if another process has already handled the failure. Code that relies on it has to check `process.ok`.

**Alternatives rejected**

- Always raise, also if the event was defused. This is also consistent (`run()` would be one more waiting process) and a smaller change of behaviour, but differs from `run()` without *until*. If you prefer it, `or event.defused` and the condition in `run()` can go.
- Call all callbacks before stopping. The commit message of !31 explains why it was not done.

**Tests.** Three new tests, one for each problem. All fail without the change.

Output of the script above with this change:

```
1. a waiter that attached after the call of run()
run() raised ValueError('spam')
waiter: resumed at 1
run() returned None
2. the same call twice, nobody handles the failure
run() raised ValueError('spam')
run() raised ValueError('spam')
3. a waiter that attached before the call handles the failure
run() returned None
waiter: resumed at 1
run() returned ValueError('spam')
```
