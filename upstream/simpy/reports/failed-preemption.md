# Keep PreemptiveResource consistent if the interrupt is refused

Patch: `patches/0002-failed-preemption.patch`. Nothing has been posted.

## Issue text

**Title:** PreemptiveResource is inconsistent after preempting a process that cannot be interrupted

`PreemptiveResource` first removes the preempted request from `users` and then interrupts its process. `Process.interrupt()` raises a `RuntimeError` if the process

1. has terminated, i.e., it ended without releasing the request, or
2. is the active process.

The slot is free then, but the preempting request is still in the queue and was not granted. The caller of `request()` never gets the request object, so it cannot cancel it either.

The exception does not always reach the process that wants to preempt. The queue is also checked when an unrelated process makes a request and when a release is processed. In the second case `Environment.run()` raises it. For the active process, an unrelated request of that process is enough: it makes the resource check its queue, a waiting request preempts the active process, and its own request raises "A process is not allowed to interrupt itself".

If the preempted request was made outside of a process, there is an `AttributeError` with the same effect.

```python
import simpy

def careless(res):
    yield res.request(priority=1)  # ends without a release

def urgent(env, res):
    yield env.timeout(1)
    try:
        res.request(priority=0)
    except RuntimeError as error:
        print('request() raised:', str(error).split(' object')[0], '...')
    print('users:', res.count, 'queue:', len(res.queue))

env = simpy.Environment()
res = simpy.PreemptiveResource(env, capacity=1)
env.process(careless(res))
env.process(urgent(env, res))
env.run()
```

Output with SimPy 4.1.2 (Python 3.11):

```
request() raised: <Process(careless) ...
users: 0 queue: 1
```

Expected: The resource stays consistent, e.g. one user (the urgent request) and an empty queue.

## Merge request text

**Title:** Keep PreemptiveResource consistent if the interrupt is refused

Preemption no longer fails:

- **The process has terminated, or there is no process.** The request is preempted without an interrupt, because there is nobody left to be interrupted. `Interruption` already ignores a process that terminates between the call of `interrupt()` and its delivery; the result is the same now if it terminated earlier.
- **The victim is the active process.** It is preempted, and the interrupt is delivered when it waits for its next event, like any other interrupt. It does not interrupt itself, the preempting request does. For this, the check "A process is not allowed to interrupt itself" moves from `Interruption.__init__()` to `Process.interrupt()`. Calling `interrupt()` on the active process still raises.

A process that preempts its own request gets the new slot and an interrupt, instead of a `RuntimeError`.

**Alternatives rejected**

- Interrupt first, then remove the user: `users` stays correct, but the request is still left in the queue and the exception still appears in unrelated calls.
- Do not preempt such a victim: the waiting request may then wait forever, without a message.
- Choose another victim: this preempts a more important request than necessary.

**Open question for the maintainers.** The exception for a terminated process also told the modeller, by accident, that a release was missing. This is silent now, as it is for `Resource`. If a request is made by a process that ends and is used by another one, that other process is not informed of the preemption; it was not before either.

**Tests.** Four new tests: terminated process, request without a process, active process preempted because of an unrelated request, and a process that preempts itself. All fail without the change.

Output of the script above with this change:

```
users: 1 queue: 0
```
