# Serve blocked requests when the first one is cancelled

Patch: `patches/0001-cancel-rescan.patch`. Nothing has been posted.

## Issue text

**Title:** Cancelling a blocked request does not serve the requests behind it

The requests of a `Container` are served in order, so a `get(5)` that has to wait blocks a `get(1)` behind it. If the `get(5)` is cancelled, the `get(1)` keeps waiting although the container holds enough. It is served only when something else makes the container check its queue: a new `get()`, or the next `put()` that is processed. If nothing does, it waits forever.

This happens with an explicit `cancel()` and with the `with` statement, as below. It also happens for `put()`, and for `PreemptiveResource` after an explicit `cancel()`: a request with `preempt=False` can block one that may preempt. (Leaving the `with` block of a `Request` also releases it, and that checks the queue.)

Related: #180 and !37 are about when queues are checked after put, get and release. This issue is about cancel.

```python
import simpy

def getter(env, name, tank, amount, patience):
    with tank.get(amount) as req:
        result = yield req | env.timeout(patience)
        print(env.now, name, 'got it' if req in result else 'gave up')

env = simpy.Environment()
tank = simpy.Container(env, capacity=10, init=3)
env.process(getter(env, 'big', tank, amount=5, patience=1))
env.process(getter(env, 'small', tank, amount=1, patience=100))
env.run()
```

Output with SimPy 4.1.2 (Python 3.11):

```
1 big gave up
100 small gave up
```

Expected: `small` gets its unit at time 1, when `big` gives up.

## Merge request text

**Title:** Serve blocked requests when the first one is cancelled

`Put.cancel()` and `Get.cancel()` check their queue again if they removed its first request. The other queue needs no check: a cancel does not change the level, and a request that is served now triggers the other queue when it is processed, as always.

**Order of events.** An unconditional check also changes the order of events where nothing was blocked, because it can come before a check that is already due at the same time. Therefore:

- Only the removal of the first request causes a check. The others did not block anybody.
- A new class attribute `_head_blocks` turns it off for `Resource`, `PriorityResource` and the stores. All requests in their queues wait for the same thing (`FilterStore` checks all get requests anyway), so nobody can be blocked by the first one. `PreemptiveResource` turns it on again. Custom subclasses of `BaseResource` have it on.

**Generator cleanup.** `__exit__()` only removes the request on `GeneratorExit`. Python may close an abandoned generator during a garbage collection at any time, and that must not serve requests in a running simulation. `Request.__exit__()` treats `GeneratorExit` specially, too.

**Cost.** 200,000 cycles that give up at the head of a `Container` queue execute 3.6 % more instructions. Request/release and put/get cycles that are served change by at most 0.5 %.

**Alternatives rejected**

- Check after every cancel, without `_head_blocks`: shorter, but in a comparison of random models with many simultaneous events it changed the order of events in 1,161 of 5,000 models with a plain `Resource`, without any benefit for them. With this patch it is 0.
- Schedule the check as an event: this adds an event to every such simulation.

In the same comparison, 1,428 of 5,000 `Container` models of 4.1.2 let time pass while the first request in a queue could be served. With this patch it is 0. (The models have whole-number times and cancel often, so these shares say nothing about ordinary models.)

**Known limits**

- `PreemptiveResource` still serves one request per check, as before. If two requests behind the cancelled one could preempt, the second one waits for the next check.
- The check can preempt, so `cancel()` on a `PreemptiveResource` can now raise the `RuntimeError` of a refused interrupt, as `request()` can. The patch "Keep PreemptiveResource consistent if the interrupt is refused" removes this error; it should be merged first or together.
- Subclasses that override `cancel()`: it is no longer called on `GeneratorExit`.
- An explicit `cancel()` in a `finally` block still checks the queue when the generator is closed.

**Tests.** Five new tests: blocked get, blocked put, blocked preemption, cancelling a request that is not the first, and generator cleanup. The first three fail without the change; the other two guard against doing too much.

Output of the script above with this change:

```
1 big gave up
1 small got it
```
