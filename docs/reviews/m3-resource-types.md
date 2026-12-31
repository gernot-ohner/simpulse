# Review of the M3 resource types

Reviewed: `priority.blood`, `store.blood`, `container.blood`, the `Struck` and `Spent` states of `ask.blood`, their tests, and what the differential test and the documents say about them, at commit 9ae607b (30 December 2026, Blood 0.0.28, SimPy 4.1.2). The review was done by an agent that did not write the code. No library code was changed.

**No difference from SimPy in the order, time or value of events was found.** The defects below concern memory, tests, limits and documents.

What that rests on:

- A second random model, written for this review, with other shapes than `differential/`: capacities of 1 to 5, 20 and infinite, 2 to 12 processes, priorities from -2^40 to 2^40, equal, infinite and NaN keys, amounts that are fractional, 1e300, 1e-300, 5e-324 and infinite, `cancel`, `leave` and `rejoin` of any recent ticket, and `end` in the middle of an operation. 100,000 models compared by log, and 60,000 more (other seeds) in which the sequence number of the event behind every wake was compared too: 0 differ.
- 17 models written by hand for the shapes that random models rarely make (chains of preemptions at one instant, a victim preempted twice, a victim inside `any_of` and `all_of` of a get and a draw, 20 equal keys with gets in between, and so on): 0 differ.
- That this model can fail was shown with faults: it differs for 56 of the 73 planted below.

Not covered by it: conditions within conditions, signals, `await_end`, two items with the same handle, and a victim that ended with its unit (a unit test has the last).

## Confirmed defects

**1. The request of a victim that heard of no grant is kept for ever (medium).** If a unit is taken away before its process hears of the grant, the ask becomes `Struck` and then `Spent`. A `Spent` ask is freed only by `leave`, `cancel` or `collect_for`. A process that handles `Preempted` by going on, which the tests bless ("a unit lost to a preemption need not be collected"), leaves about 92 bytes behind each time: 1.6 MB after 10^6 rounds with `leave`, 94 MB without. SimPy frees the request. Open question OPEN-18, on kept records, does not name this case. Reproduction: `differential/review_cases/types/growth_tests.blood` (skipped test 1) and `preempted_request_growth.py`.

**2. A cancelled request of a priority resource can be kept for ever (medium).** It stays in `line` until it is the best. Behind a steady stream of better requests that never happens. Three regular customers and one that reneges with a worse priority: 204 MB after 10^6 rounds, against 1.5 MB with a plain `Resource`. SimPy removes a cancelled request at once. OPEN-18 says the record is kept "until it reaches the head of its queue", which reads as a delay; here it has no end. Reproduction: the same file (skipped test 2) and `cancelled_request_growth.py`.

**3. An infinite amount makes the level NaN, and the container is dead without a word (low).** `BadAmount` refuses NaN because "SimPy accepts [it] and then never serves", but infinity passes. In a container of infinite capacity, `fill(inf)` and then `draw(inf)` give a level of NaN, and no later operation is served. SimPy does the same, so the order of events is right; the guard misses the case it was made for, and no document mentions it.

**4. An index out of range is a trap and not a `ModelError` (low).** `StoreId`, `ContainerId` and `ResourceId` have a public `index`. `StoreId { index: 3 }` in a model without stores stops the program with `bounds_check` in `get_where`; the same holds for `level` and `request_with`.

## Gaps in the tests

73 single-line faults were planted, none of them listed in section 4.8 of the specification.

| Part | Faults | No unit test fails | Differential test equal | Neither notices |
| --- | --- | --- | --- | --- |
| `priority.blood` | 19 | 4 | 6 | 2 |
| `Struck` and `Spent` | 16 | 3 | 5 | 2 |
| `container.blood` | 19 | 6 | 12 | 4 |
| `store.blood` | 19 | 3 | 4 | 1 |

**5. Nine faults pass both the unit tests and the differential test (medium).** None is equivalent: for each, a short test was written that passes on the library and fails on the fault.

| Fault | What a test needs |
| --- | --- |
| The search for the worst user compares each with the first, not with the worst so far | Capacity 3, users of priority 5, 9, 7 in that order, then a request of 0. The differential test has no preemptive resource with more than 2 units |
| The event of a fill or draw scans container 0 | A second container on which somebody waits. The differential test has one container only, and no unit test makes a draw wait on a second one |
| Priorities compared by the sign of `a - b` | Priorities `i64` MIN and MAX: the subtraction overflows |
| `delivered` is not reset after the grant of a lost unit | Another process calls `collect()` in a later wake: it is handed the unit that the first lost |
| A `Spent` ask stays a member of its condition | A look at the number of conditions: the record is never freed |
| `collect_item` answers for a put in a condition | `collect_item` on the ticket of a put gives an item that is not there |
| A draw fits if `level - amount >= 0` | An infinite amount |
| A fill always fits an infinite container | A level that is infinite already |
| Amounts up to 1e-12 are refused | A small amount |

**6. Seven more faults fail no unit test and are caught by the differential test only.** Equal keys ordered by pid; of equal users the one with the smallest pid loses; `strike` does not compare serial numbers, so it hits a new ask in the slot; the event of a fill, of a draw and of a put scans its own queue too; `HandleIs` takes any handle from the given one on.

## False, stale or incomplete claims

Fifteen were checked.

| Claim | Verdict |
| --- | --- |
| Specification 4.8, numbers of the container and priority rows | **Stale.** All 14 that were recounted differ, see below |
| `simpy-suspected-bugs.md`: "Where SimPy silently loses a unit or an item ... the loss is reported" | **False for items and amounts.** They are lost in silence, as in SimPy; specification 3.5 and design 4 say so |
| Design 6: "Where SimPy loses something without a word, simpulse reports it" | **False** for the same reason. The list below it has units only |
| Specification 4.1: "container levels stay within bounds" | **False.** Section 3.5 and a unit test have a level of 1.7000000000000002 in a container of 1.7; see also finding 3 |
| Specification 4.1: every invariant is "exercised over generated models" | **Not found** for containers and for priorities. The property tests named there are on the plain resource |
| Design 5: tests "one for each rule" | **Not so** for 6.6, 9.10 and 9.11 |
| Design 6, list of what simpulse lacks | **Incomplete.** A process cannot wait for its own release (6.6); only a comment in `priority_tests.blood` says so |
| OPEN-18, list of the records that are kept | **Incomplete**, findings 1 and 2 |
| Specification 4.9: "Stored trace hashes detect behavioural change" | **Weaker than it reads.** A line has the kind and the index of the store or container, but no key, handle or amount. Two runs that hand over different items have the same trace (verified) |
| Specification 5: 372, 4, 22 and 12 tests | True |
| `differential/run.sh`, 5,000 models: none differ | True |
| `simpy_cases/check.sh` | True: 114 cases, none differ |
| `store.blood`: a NaN key "spoils the order", and no filter but `Any` admits it | True, and the spoiled order is SimPy's (keys 5, NaN, 3, 1 come out as 3, 1, NaN, 5) |
| Specification 3.5: a level can pass the capacity by rounding (1.7, 0.6, 1.1) | True |
| Specification 3.5: equal keys leave a priority store in the order of `heapq` | True, with 20 equal keys and gets in between too |

Section 4.8 on the same 5,000 models:

| Fault | Written | Counted |
| --- | --- | --- |
| Container: a fill fits only if there is more room than it needs | 1,782 | 1,691 |
| Container: the event of an operation scans no queue | 1,080 | 1,069 |
| Container: the event of an operation scans its own queue | 1,069 | 1,061 |
| Container: a new operation goes to the front of its queue | 845 | 759 |
| Container: a scan serves one operation at most | 51 | 52 |
| Container: a fill serves draws in the step that makes it, and a draw fills | 295 | 422 |
| Priorities: an equal key is preempted | 425 | 405 |
| Priorities: of users with equal keys the last loses its unit | 65 | 67 |
| Priorities: a preemption raises `in_use` | 2,022 | 2,038 |
| Priorities: a head without `preempt` preempts | 2,162 | 2,216 |
| Priorities: the `preempt` flag is not in the key | 548 | 521 |
| Priorities: the key of a user has the time of its grant | 547 | 515 |
| Priorities: `since` is the time of the request | 1,088 | 1,116 |
| Priorities: equal keys are served last first | 354 | 333 |

The faults were written from their descriptions. Where a description leaves room (295 against 422), the original may have been another line.

## SimPy cases without a faithful counterpart

There are 47 cases in sections 6 to 9; 38 have a unit test with the same scenario and the same order of events.

- None possible: `06_priority_yield_release` (nobody waits for a release), `09_filterstore_state_change_unnoticed` (filters are values), `09_filterstore_removes_by_equality` (nobody can tell the two items apart).
- `09_filterstore_scan_order`: the result is compared. The order in which filters are tried cannot be seen.
- `07_preempt_refused_interrupt`: only the half with the ended victim. **The half in which a process loses its unit to its own better request has no unit test.** Checked here: `SelfInterrupt`, as in SimPy up to the error.
- `07_preempt_refused_when_victim_runs`: as far as the error, which ends the run.
- `07_preempt_victim_waiting_elsewhere`: the test goes on waiting where the case cancels. The cancel was checked here and agrees.
- `07_preempt_noop_release_triggers`: another scenario for the same rule, since a unit cannot be released twice.
- `06_priority_one_grant_per_trigger`: the same order at other times.

## Misuse that gives a silently wrong run

- The id of another model with the same index is accepted. The id of a plain store of model A, used in model B, put its items into B's priority store with that index.
- An id of one kind does not compile as another, but `StoreId { index: r.index }` does.
- Two items with the same handle are two items; `HandleIs` takes the older.
- NaN keys and infinite amounts, see above.

## Scaling and memory

One run each on a loaded machine; times are rough.

| Model | Result |
| --- | --- |
| 10^6 items in and out, each kind of store, capacity `u64` MAX | 0.13 to 0.36 s, 32 MB |
| 1,000 gets of the newest of 10,000, 80,000 items in a filter store | 0.07 s, 0.43 s: linear in the items |
| Filter store, n gets that find nothing: 8,000, 16,000, 32,000, 64,000, 90,000 | 0.5, 1.3, 5.6, 22.7, 39 s: **quadratic**. Every new get scans all that wait, also if the store is empty |
| The same in SimPy: 1,000, 2,000, 4,000 | 0.07, 0.29, 1.34 s: quadratic too, about ten times slower |
| Victims that forget their request, 10^4, 10^5, 10^6 rounds | 2.1, 10.8, 94 MB (with `leave`: 1.6 MB throughout) |
| Reneging behind better requests, 10^4, 10^5, 10^6 rounds | 4.0, 24.5, 204 MB (plain resource: 1.5 MB throughout; SimPy: 21 MB at 10^4 and 20 MB at 10^5) |

`preempt_worst` and `strike_user` go through all users, so a preemptive resource with many units costs time in proportion to them (read in the code, not measured).

## Not done

- 10^5 waiting gets were not run; 90,000 were.
- The rows of 4.8 on stores were not recounted.
- Finding 4 was seen in tests inside the library's namespace; an outside package can build the same ids, since the field is public.
