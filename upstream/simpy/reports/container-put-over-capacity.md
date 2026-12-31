# Refuse Container.put() of more than the capacity

Patch: `patches/0005-container-put-over-capacity.patch`. Nothing has been posted.

## Issue text

**Title:** Container.put() of more than the capacity blocks all other puts forever

`Container.put(amount)` with an amount larger than the capacity can never succeed. It is accepted without a message, stays at the head of the put queue and blocks all put requests behind it.

```python
import simpy

env = simpy.Environment()
tank = simpy.Container(env, capacity=5)
try:
    tank.put(6)
except ValueError as error:
    print('put(6) raised ValueError:', error)
small = tank.put(1)
env.run()
print('put(1) succeeded:', small.triggered, '| level:', tank.level)
```

Output with SimPy 4.1.2 (Python 3.11):

```
put(1) succeeded: False | level: 0
```

Expected: `put(6)` raises a `ValueError`, as `put(0)` does and as `Container(env, capacity=5, init=6)` does.

## Merge request text

**Title:** Refuse Container.put() of more than the capacity

`ContainerPut` raises a `ValueError` if the amount is larger than the capacity.

This changes the behaviour of models that make such a request and give up after some time, and of models that change the private `_capacity` during the simulation.

`Container.get()` of more than the capacity can never succeed either. It is not changed here; it could get the same check.

**Tests.** One new test, which fails without the change.

Output of the script above with this change:

```
put(6) raised ValueError: amount(=6) must be <= capacity(=5).
put(1) succeeded: True | level: 1
```
