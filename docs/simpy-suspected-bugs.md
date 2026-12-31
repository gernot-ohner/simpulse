# Suspected bugs in SimPy 4.1.2

While recording SimPy's behaviour for the parity work ([simpy-semantics.md](simpy-semantics.md)), some of it looked accidental: a side effect of the implementation that no model author would ask for. This note lists those places and what SimPy's own tracker says about each.

**Status (30 December 2026).** Every entry is reproduced: its cases in [differential/simpy_cases/](../differential/simpy_cases/) give their recorded logs on SimPy 4.1.2 with Python 3.11. Every entry except 19, which was added later, was then compared with SimPy's issue tracker (all publicly listed issues and merge requests at gitlab.com/team-simpy/simpy, with comments), its 4.1.2 documentation, changelog and tests, its mailing list and Stack Overflow. Nothing has been reported upstream from here. 4.1.2 is the newest release, and the tracker's main branch has no later fix.

| Upstream | Entries |
| --- | --- |
| Not searched for | 19 |
| Not found anywhere | 3, 5, 8, 9, 10, 13, 14, 15, 18, and half of 1 and of 4 |
| Known, still open | 2, 6, 17 |
| Known, closed without a change | 7, 11 |
| Documented as intended | 12, and half of 1, 4 and 16 |

The rule numbers refer to simpy-semantics.md, which gives SimPy's source lines. Not checked: commit messages (GitLab's rate limit) and the pull requests of SimPy's former Bitbucket home. Issues 154, 162 and 179 are not publicly listed. A search that finds nothing is weak evidence that nothing exists.

simpulse's position (decided 30 December 2026): where simpulse has the construct, it copies SimPy's order of events exactly, so that the differential tests stay strict. Where SimPy silently loses a unit of a resource, simpulse cannot do so, because a unit is a linear value: the loss is reported (`Report.units_reclaimed`, or a model error). Items of a store and amounts of a container are not linear; where SimPy loses them (entry 7), simpulse loses them too, and nothing reports it. The M3 design note records the details per construct.

## Likely bugs

These lose something, block for ever, or stop a run that a model would expect to continue.

| # | Rule | What happens | Case | Upstream |
| --- | --- | --- | --- | --- |
| 1 | 5.13 | An operand of a condition that fails after the condition has triggered is not defused and stops the run. This holds for a failure long after `AnyOf` fired, and for a second failure at the same instant, which the waiting process would have handled. | `05_condition_late_failure`, `05_condition_two_failures` | The late failure is intended: the docstring of upstream's test `test_cond_with_uncaught_error` says such errors "cause the simulation to crash". That is in a test, not in the user documentation. The same-instant failure was not found; the test does not exercise it. |
| 2 | 5.11 | When an outer condition is processed, its inner conditions are detached from their operands. An inner condition that has not fired by then never fires, and a process that waits for it directly waits for ever. | `05_condition_shared_inner_dies` | Known, open: [#184](https://gitlab.com/team-simpy/simpy/-/issues/184) (July 2026), no reply from a maintainer. The recursion came from the fix of a memory leak ([#85](https://gitlab.com/team-simpy/simpy/-/issues/85)), and an upstream test asserts it. |
| 3 | 7.14 | `PreemptiveResource`: if the victim cannot be interrupted (it ended without releasing, or it is the running process), the error comes out of whichever call caused the scan. By then the victim's unit is free and the preempting request is still queued, not granted. | `07_preempt_refused_interrupt`, `07_preempt_refused_when_victim_runs` | Not found. |
| 4 | 7.13 | `PreemptiveResource`: a preempting request that is not at the head of the queue does not preempt. Once it is the head it preempts in the next scan, whatever causes it: an unrelated request, or a release that frees nothing. | `07_preempt_blocked_behind_head`, `07_preempt_late_by_unrelated_request`, `07_preempt_noop_release_triggers` | That a request behind the head does not preempt is intended: the Resources guide says preempt requests "are not allowed to cheat and jump over a higher prioritized request", and [#55](https://gitlab.com/team-simpy/simpy/-/issues/55) (2014, closed) discusses it. The later preemption by an unrelated trigger was not found. |
| 5 | 8.7 | `Container`: cancelling the entry that blocks a queue does not rescan the queue. Entries behind it that could now be served wait until some other call or event scans the queue. It also happens with the recommended `with tank.get(5) as g: yield g \| env.timeout(1)`, on the put side, and in `PreemptiveResource`. | `08_container_cancel_does_not_retry` | Not found. Nearest: [#180](https://gitlab.com/team-simpy/simpy/-/issues/180) and merge request !37 (both open), about deferred triggering after put, get and release; they do not mention cancel. |
| 6 | 1.9 | Reneging (`yield req \| env.timeout(patience)`): if the unit is released at the instant at which patience runs out, the request can be granted between the timeout and the condition. The process sees `req in result` as False, `cancel()` does nothing, and the unit is lost unless the request was made with `with`. | `01_leave_renege_tie_grant_unseen`, `01_leave_renege_tie_with` | Known, open: [#171](https://gitlab.com/team-simpy/simpy/-/issues/171) (January 2025), answered there as expected behaviour. The advice given is to use `with`, or to cancel and release. |
| 7 | 9.6 | The same tie on a `Store` or `Container` get: the item or amount has been taken and is lost. `with store.get()` does not put it back. An interrupt at that instant has the same effect. | `09_store_renege_loses_item`, `08_container_interrupted_get_loses_amount`. The two other combinations (a Container get tied with a timeout, a Store get interrupted) were confirmed by hand and have no case file yet. | Known, closed without a change: [#98](https://gitlab.com/team-simpy/simpy/-/issues/98) (2017) and [#126](https://gitlab.com/team-simpy/simpy/-/issues/126) (2018), where the advice is to test `req.triggered`. The interrupt variant was not found. |
| 8 | 10.5 | `run(until=event)`: if the event fails during the run, `run` raises the original exception even if a waiting process handled it, and processes that attached to the event after the call are never resumed. | `10_env_until_failed_event` | Not found for a failing event. Related: [#168](https://gitlab.com/team-simpy/simpy/-/issues/168), fixed in 4.1.2 by merge request !31, repaired the lost waiters for a *successful* event only. |
| 9 | 10.4 | `run(until=event)` with an event that failed before the call returns the exception as a value and does not raise it. So after one failed process, a first `run(until=p)` raises and a second identical call returns the exception. | `10_env_until_processed_event` | Not found. Upstream's test covers a successful event only. |
| 10 | 3.11 | `Event.trigger()` does not check whether its event was triggered already. It overwrites the value and schedules the event again; the second processing stops the run with a `TypeError` far from the cause. | `03_event_trigger_overwrites` | Not found. `succeed()` and `fail()` document an error for this; `trigger()` documents nothing. |

## Sharp edges

These follow from the design, and each can be argued to be the caller's mistake. They still lose a unit or block without any message.

| # | Rule | What happens | Case | Upstream |
| --- | --- | --- | --- | --- |
| 11 | 1.7 | `release()` of a request that is still pending does not take it out of the queue. It is granted later to nobody, and the unit is lost. | `01_leave_release_pending` | Known, closed without a change: [#131](https://gitlab.com/team-simpy/simpy/-/issues/131) (2019), also [#121](https://gitlab.com/team-simpy/simpy/-/issues/121). A maintainer considered letting `release()` cancel implicitly and hesitated over the cost. |
| 12 | 2.4 | An interrupted process's pending request stays in the queue. Unless the process cancels it, it is granted to nobody and the unit is lost. | `02_interrupt_pending_request_stays` | Documented as intended: the Resources guide says a process that stops waiting "has to call the event's `cancel()` method". |
| 13 | 8.10 | `Container`: a put larger than the capacity is accepted and blocks the put queue for ever. | `08_container_put_larger_than_capacity` | Not found. |
| 14 | 1.4 | A second `cancel()` of a pending request raises Python's `ValueError` from `list.remove`. | `01_leave_cancel_twice` | Not found. |
| 15 | 9.10 | `FilterStore`: the chosen item is removed by equality, so the first item *equal* to it goes, which need not be the one the filter chose. | `09_filterstore_removes_by_equality` | Not found. |
| 19 | 8.11 | `Container`: infinite and NaN amounts are accepted. After `put(inf)` and `get(inf)` in a container without a limit the level is NaN, and no later put or get is served. A NaN amount never is, and blocks its queue. simpulse refuses both (`BadAmount`). | `08_container_infinite_amount` | Not searched for. |

## Documentation that disagrees with the code, or with itself

| # | Rule | Documentation | Code | Case | Upstream |
| --- | --- | --- | --- | --- | --- |
| 16 | 6.2, 7.4 | `PriorityRequest.preempt`: "PriorityResource ignores this flag". But `PriorityRequest.key` in the same class documents the flag as the last part of the sort key. | The flag is part of the sort key. It orders requests of equal priority and time in a `PriorityResource`, and in a `PreemptiveResource` it lets a request preempt a user of the same priority and the same instant. | `06_priority_preempt_flag_orders_ties`, `07_preempt_equal_priority_same_instant` | The documentation contradicts itself. No report found. |
| 17 | 9.13 | `PriorityStore` stores objects "in priority order" and "maintains items in sorted order". Nothing is said about equal priorities. | Items of equal priority do not leave in arrival order: a b c d e leave as a c e b d. Up to three equal items do leave in arrival order; the order breaks from four. | `09_prioritystore_ties_not_stable` | Known, open: [#111](https://gitlab.com/team-simpy/simpy/-/issues/111) (2018). A maintainer answered that first-in-first-out would add overhead that not every application needs. Upstream's test `test_priority_store_stable_order` expects insertion order but uses three items, so it passes. |
| 18 | 3.9 | `Event.defused`: defuse "by setting `defused` to `True`". Nothing is said about other values. | Assigning any value, including False, defuses. | `03_event_defused` | Not found. A gap in the documentation more than a contradiction. |

The section "Where the documentation and the source disagree" at the end of simpy-semantics.md lists ten such places in all, including `Process.target` during an interrupt, the return value of `Event.trigger`, and `run(until=env.timeout(5))` against `run(until=5)`.

## Candidates for a report

Nothing has been posted. The three that look most worth reporting:

1. **Entry 5.** It affects the documented `with` idiom, silently stalls processes that could be served, and the fix looks small: rescan the queue after a successful cancel. #180 and !37 are related.
2. **Entry 3.** An exception leaves the resource inconsistent: the victim is removed from the users before the interrupt is checked, so the unit is free while the request stays queued. The answer may be that not releasing is the user's mistake; the stronger case is `07_preempt_refused_when_victim_runs`, where an unrelated request raises.
3. **Entries 8 and 9 together.** Merge request !31 already calls lost waiters of `run(until=...)` a bug and fixed the success path only.

Two smaller contributions: the three-item test would be worth a comment on #111 (entry 17), and entry 2 confirms #184.

## What is still to do

- Decide whether to report, and under whose name. Each case file is already close to the shortest script that shows its entry.
- Add case files for the two unrecorded variants of entry 7.
- The logs were made with Python 3.11 and SimPy 4.1.2 only.
