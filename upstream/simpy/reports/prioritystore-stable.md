# Optional: make PriorityStore stable for items of equal priority

Patch: `patches/0007-prioritystore-stable.patch`. Nothing has been posted.

## Issue text

**Title:** PriorityStore does not keep the order of items of equal priority

See #111. Items of equal priority do not leave a `PriorityStore` in the order in which they were put into it. The test `test_priority_store_stable_order` expects this order, but it uses three items only, and the order changes from four items on.

```python
import simpy

env = simpy.Environment()
store = simpy.PriorityStore(env)
for name in 'abcde':
    store.put(simpy.PriorityItem(1, name))
print(*(store.get().value.item for _ in 'abcde'))
```

Output with SimPy 4.1.2 (Python 3.11):

```
a c e b d
```

Expected: `a b c d e`

## Merge request text

**Title:** Optional: make PriorityStore stable for items of equal priority

In #111 the objection to a stable order was its overhead for applications that do not need it. This patch keeps the items in a sorted list (`bisect.insort()`) instead of a heap. This is stable without a counter, and `PriorityStore.items` still contains the plain items.

Microseconds per `put()` and `get()`, best of three runs (Python 3.11), for a store that holds a number of items:

| Items | Type | Heap (4.1.2) | Heap with counter | Sorted list |
| ---: | --- | ---: | ---: | ---: |
| 0 | float | 2.80 | 2.92 | 2.86 |
| 0 | PriorityItem | 2.76 | 2.95 | 2.87 |
| 10 | float | 2.81 | 3.20 | 2.82 |
| 10 | PriorityItem | 3.25 | 3.79 | 3.06 |
| 100 | float | 2.86 | 3.42 | 2.93 |
| 100 | PriorityItem | 3.60 | 4.45 | 3.28 |
| 1,000 | float | 2.90 | 3.75 | 3.48 |
| 1,000 | PriorityItem | 3.90 | 5.11 | 3.95 |
| 10,000 | float | 2.98 | 3.88 | 8.53 |
| 10,000 | PriorityItem | 4.29 | 5.68 | 9.40 |
| 100,000 | float | 3.04 | 3.84 | 47.44 |
| 100,000 | PriorityItem | 4.37 | 6.18 | 50.59 |

- **Sorted list (this patch):** about as fast as the heap up to 1,000 items, for `PriorityItem` a little faster at 10 and 100 items, because it needs fewer comparisons. With more items it is slower, because each operation moves the list in memory: 2 to 3 times at 10,000 items, more than 10 times at 100,000.
- **Heap with an insertion counter:** its overhead does not grow like that, but it applies to every store, and `items` contains wrapper objects.

A program that fills `items` itself has to sort it now; a heap is not sufficient.

If large stores matter more, the counter is the better choice. If neither cost is acceptable, the documentation could say that the order of equal items is undefined.

**Tests.** One new test with 20 items, which fails without the change.

Output of the script above with this change:

```
a b c d e
```
