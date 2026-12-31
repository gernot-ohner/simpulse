# Allow to cancel a pending request twice

Patch: `patches/0006-cancel-twice.patch`. Nothing has been posted.

## Issue text

**Title:** Cancelling a request within its with block raises ValueError

Leaving the `with` block of a request cancels it. If the request is still waiting and was already cancelled explicitly, this second `cancel()` raises "ValueError: list.remove(x): x not in list". The same happens for two explicit calls. Cancelling a request that was triggered has no effect, however often it is done.

```python
import simpy

def customer(env, res):
    with res.request() as req:
        yield req | env.timeout(1)
        req.cancel()
    print('done at', env.now)

env = simpy.Environment()
res = simpy.Resource(env, capacity=1)
res.request()  # keeps the resource busy
env.process(customer(env, res))
try:
    env.run()
except ValueError as error:
    print('ValueError:', error)
```

Output with SimPy 4.1.2 (Python 3.11):

```
ValueError: list.remove(x): x not in list
```

Expected: The second `cancel()` has no effect.

## Merge request text

**Title:** Allow to cancel a pending request twice

`Put.cancel()` and `Get.cancel()` ignore that the request is not in the queue any more. `Resource._do_get()` treats a second release in the same way.

This patch and "Serve blocked requests when the first one is cancelled" change the same lines. `patches/combined/` contains a version of both.

**Tests.** One new test for get and put requests, which fails without the change.

Output of the script above with this change:

```
done at 1
```
