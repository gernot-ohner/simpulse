# Suspected bugs in SimPy 4.1.2

While recording SimPy's behaviour for the parity work ([simpy-semantics.md](simpy-semantics.md)), some of it looked accidental: a side effect of the implementation that no model author would ask for. This note lists those places, so that they can be checked against SimPy's issue tracker and reported.

Status of every entry: **reproduced, not confirmed as a bug.** Each has a runnable case in [differential/simpy_cases/](../differential/simpy_cases/) with its recorded log in `expected/`, and the rule number refers to simpy-semantics.md, which gives the source lines. Nobody has yet compared the list with SimPy's issue tracker or asked its maintainers. Some entries may be known, intended or documented elsewhere.

simpulse's position for all of them (decided 30 December 2026): where simpulse has the construct, it copies SimPy's order of events exactly, so that the differential tests stay strict. Where SimPy silently loses a unit or an item, simpulse cannot do so, because a unit is a linear value: the loss is reported (`Report.units_reclaimed`, or a model error). The M3 design note records the details per construct.

## Likely bugs

These lose something, block for ever, or stop a run that a model would expect to continue.

| # | Rule | What happens | Case |
| --- | --- | --- | --- |
| 1 | 5.13 | An operand of a condition that fails after the condition has triggered is not defused and stops the run. This also holds for a second failure at the same instant, which the waiting process would have handled, and for a failure long after `AnyOf` fired. | `05_condition_two_failures`, `05_condition_late_failure` |
| 2 | 5.11 | When an outer condition is processed, its inner conditions are detached from their operands. An inner condition that has not fired by then never fires, and a process that waits for it directly waits for ever. | `05_condition_shared_inner_dies` |
| 3 | 7.14 | `PreemptiveResource`: if the victim cannot be interrupted (it ended without releasing, or it is the running process), the error comes out of whichever call caused the scan. By then the victim's unit is free and the preempting request is still queued, not granted. | `07_preempt_refused_interrupt`, `07_preempt_refused_when_victim_runs` |
| 4 | 7.13 | `PreemptiveResource`: a preempting request that is not at the head of the queue does not preempt. Once it is the head it preempts in the next scan, whatever causes it: an unrelated request, or a release that frees nothing. Preemption therefore happens at a time unrelated to the request. | `07_preempt_blocked_behind_head`, `07_preempt_late_by_unrelated_request`, `07_preempt_noop_release_triggers` |
| 5 | 8.7 | `Container`: cancelling the entry that blocks a queue does not rescan the queue. Entries behind it that could now be served wait until some other call or event scans the queue. | `08_container_cancel_does_not_retry` |
| 6 | 1.9 | Reneging (`yield req \| env.timeout(patience)`): if the unit is released at the instant at which patience runs out, the request can be granted between the timeout and the condition. The process sees `req in result` as False, `cancel()` does nothing, and the unit is lost unless the request was made with `with`. | `01_leave_renege_tie_grant_unseen`, `01_leave_renege_tie_with` |
| 7 | 9.6 | The same tie on a `Store` or `Container` get: the item or amount has been taken and is lost. `with store.get()` does not put it back. An interrupt at that instant has the same effect. | `09_store_renege_loses_item`, `08_container_interrupted_get_loses_amount` |
| 8 | 10.5 | `run(until=event)`: if the event fails during the run, `run` raises the original exception even if a waiting process handled it, and processes that attached to the event after the call are never resumed. | `10_env_until_failed_event` |
| 9 | 10.4 | `run(until=event)` with an event that failed before the call returns the exception as a value and does not raise it. | `10_env_until_processed_event` |
| 10 | 3.11 | `Event.trigger()` does not check whether its event was triggered already. It overwrites the value and schedules the event again; the second processing stops the run with a `TypeError` far from the cause. | `03_event_trigger_overwrites` |

## Sharp edges

These follow from the design, and each can be argued to be the caller's mistake. They still lose a unit or block without any message.

| # | Rule | What happens | Case |
| --- | --- | --- | --- |
| 11 | 1.7 | `release()` of a request that is still pending does not take it out of the queue. It is granted later to nobody, and the unit is lost. | `01_leave_release_pending` |
| 12 | 2.4 | An interrupted process's pending request stays in the queue. Unless the process cancels it, it is granted to nobody and the unit is lost. | `02_interrupt_pending_request_stays` |
| 13 | 8.10 | `Container`: a put larger than the capacity is accepted and blocks the put queue for ever. | `08_container_put_larger_than_capacity` |
| 14 | 1.4 | A second `cancel()` of a pending request raises Python's `ValueError` from `list.remove`. | `01_leave_cancel_twice` |
| 15 | 9.10 | `FilterStore`: the chosen item is removed by equality, so the first item *equal* to it goes, which need not be the one the filter chose. | `09_filterstore_removes_by_equality` |

## Documentation that disagrees with the code

| # | Rule | Documentation | Code | Case |
| --- | --- | --- | --- | --- |
| 16 | 6.2, 7.4 | `PriorityRequest.preempt`: "PriorityResource ignores this flag". | The flag is part of the sort key. It orders requests of equal priority and time in a `PriorityResource`, and in a `PreemptiveResource` it lets a request preempt a user of the same priority and the same instant. | `06_priority_preempt_flag_orders_ties`, `07_preempt_equal_priority_same_instant` |
| 17 | 9.13 | `PriorityStore` stores objects "in priority order" and "maintains items in sorted order". Nothing is said about equal priorities. | Items of equal priority do not leave in arrival order: a b c d e leave as a c e b d. The order is whatever `heapq` gives. | `09_prioritystore_ties_not_stable` |
| 18 | 3.9 | `Event.defused`: defuse "by setting `defused` to `True`". | Assigning any value, including False, defuses. | `03_event_defused` |

The section "Where the documentation and the source disagree" at the end of simpy-semantics.md lists ten such places in all, including `Process.target` during an interrupt, the return value of `Event.trigger`, and `run(until=env.timeout(5))` against `run(until=5)`.

## What is still to do

- Compare each entry with SimPy's issue tracker and changelog, and record here whether it is known.
- Decide which to report, and reduce each of those to the shortest script that shows it. The case files are already close to that.
- The logs were made with Python 3.11 and SimPy 4.1.2 only.
