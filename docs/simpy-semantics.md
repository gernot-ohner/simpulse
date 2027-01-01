# What SimPy 4.1.2 does, event by event

This document records the behaviour of SimPy 4.1.2 for the features that simpulse still lacks. It is written for the people who implement them and who must match SimPy event for event without reading its source.

Every numbered rule names the source lines it follows from (paths are relative to the `simpy` package) and the cases that show it. A case is a script in `differential/simpy_cases/`; its log is in `differential/simpy_cases/expected/`. `differential/simpy_cases/check.sh` runs them all and compares. If this document and a log disagree, the log is right.

## Common ground

### Words

| Word | Meaning |
| --- | --- |
| schedule | SimPy's heap of `(time, priority, eid, event)`. The eid is a counter: every scheduling takes the next number. |
| urgent, normal | Priority 0 and 1. Only a process start, an interrupt and the stop of `run(until=<number>)` are urgent. Priority -1 occurs in one place, rule 10.2. |
| to trigger | To give an event its outcome and value and put it on the schedule. It happens at a call and wakes nobody. |
| to process | To take an event off the schedule and run its callbacks. Processes are resumed only here. |
| pending | Not triggered. |
| at call time | Inside the statement that the running process executes, before that statement returns. |

"At once" below always means at call time. An event triggered at once is still processed later, after everything that is ahead of it at the same instant.

### The loop

Each step takes the smallest entry `(time, priority, eid)`, sets the clock, marks the event as processed, and runs its callbacks in the order in which they were attached (core.py:189-198). A callback either resumes a process, triggers a condition, or makes a resource look at a queue. A failed event that no callback has defused stops the run after its callbacks (core.py:206-212).

A process that yields an event attaches itself at the end of that event's callbacks. If the event has already been processed, the process is not suspended at all (rule 3.4).

### What all resources share

A request, a put, a release and a get are one mechanism (resources/base.py:48-55, 99-106, 217-280). `Resource` calls its put `request` and its get `release`.

| Step | A put (or request) | A get (or release) |
| --- | --- | --- |
| At call time, first | joins the end of the put queue (in a priority resource, its sorted place) | joins the end of the get queue |
| At call time, second | the put queue is scanned **from its head** | the get queue is scanned **from its head** |
| When its event is processed, first | the **get** queue is scanned from its head | the **put** queue is scanned from its head |
| When its event is processed, second | the waiting process is resumed | the waiting process is resumed |

A scan tries one entry after the other. What it does after each one is the main difference between the resources:

| Resource | After serving an entry | After an entry that cannot be served |
| --- | --- | --- |
| `Resource`, `PriorityResource`, `PreemptiveResource` (requests) | stops | stops |
| `Store`, `PriorityStore` (puts and gets), `FilterStore` (puts) | stops | stops |
| `Container` (puts and gets) | goes on | stops |
| `FilterStore` (gets) | goes on | goes on |

Serving changes the resource at once (users, level, items), triggers the entry's event with normal priority at the current time, and removes the entry from the queue.

### Reading a log

```
5.0 env schedule at=5.0 prio=1 eid=9 Request[c]    a scheduling: when, priority, number, type, label
5.0 env process prio=1 eid=9 Request[c]            the event is processed; what follows happens inside it
5.0 c granted                                      something that a process did
```

The label is the process that made the event, or a name given by the case. `Event[stop]` is the stop event of `run(until=<number>)`.

Not every event has to exist in a reimplementation. One that, when it is processed, resumes nobody, triggers no scan and no condition, and has not failed can be seen only through the clock (`run()` ends at the time of the last event), through `peek()` and `step()`, and through the numbers themselves. The relative order of all other events stays the same without it. A `Release` that frees nothing is **not** such an event (rule 1.6).

## 1. Leaving a wait

| Action | Events created | Priority | When |
| --- | --- | --- | --- |
| A process stops waiting for a timeout | none; the timeout stays | | |
| `cancel()` of a pending request | none | | |
| `cancel()` of a triggered request | none; no effect at all | | |
| Leaving `with resource.request()`, in any state | one `Release` | normal | at once |
| `yield req \| env.timeout(d)` | the timeout; one condition event | normal | timeout at once; condition when the first operand is processed |

1.1. A timeout cannot be withdrawn. A process that leaves it (after an interrupt, or because another event won) is taken off its callbacks and nothing else. The timeout is processed at its time and moves the clock. Source: events.py:245, 309; core.py:189. Case: `01_leave_timeout_stays`.

1.2. `cancel()` of a pending request removes it from the queue at once. No event is created, the request is never triggered, and the queue is not scanned. Source: resources/base.py:80-81. Case: `01_leave_cancel_pending`.

1.3. `cancel()` of a triggered request does nothing, whether or not its grant has been processed. The unit stays taken until it is released. Source: resources/base.py:80. Case: `01_leave_cancel_granted`.

1.4. A second `cancel()` of a request that was still pending raises an error in the caller. Source: resources/base.py:81. Case: `01_leave_cancel_twice`.

1.5. Leaving `with resource.request() as req` does two things in this order: `cancel()`, then `release(req)`. Before the grant, the request leaves the queue, and a `Release` event is created although nothing was held. After the grant was triggered but before it was processed, the unit is free at once, the grant event is still processed and resumes nobody, and the next waiter is granted when the `Release` event is processed. After the grant it is an ordinary release. Source: resources/resource.py:91-95, 219-224. Cases: `01_leave_with_exit_pending`, `01_leave_with_exit_granted_unprocessed`, `01_leave_cancel_pending` (c, after the grant).

1.6. A `Release` of a request that holds no unit frees nothing and raises nothing, but it is a full event: when it is processed, the request queue is scanned. In a `PreemptiveResource` that scan can preempt somebody. Source: resources/resource.py:219-224; resources/base.py:105. Cases: `01_leave_with_exit_pending`, `07_preempt_noop_release_triggers`.

1.7. `release()` of a pending request does not take it out of the queue. It is granted later to nobody, and the unit is lost. Source: resources/resource.py:219-224. Case: `01_leave_release_pending`.

1.8. Reneging with `yield req | env.timeout(patience)`: the process is resumed one event after the operand that decided it. When patience has run out, the request is still in the queue until the process cancels it. Source: events.py:591-606. Case: `01_leave_renege_patience_wins`.

1.9. If the unit is released at the instant at which patience runs out, the grant can be triggered between the timeout and the condition. The process then sees `req in result` False while `req.triggered` is True. `cancel()` does nothing (rule 1.3) and the unit is lost, unless the request was made with `with`, which releases it. Source: events.py:566; resources/base.py:80. Cases: `01_leave_renege_tie_grant_unseen`, `01_leave_renege_tie_with`.

1.10. If the generator is closed from outside, `with` cancels but does not release. Source: resources/resource.py:92-95. Case: `01_leave_generator_closed`.

**Traps**

- The final time of a run includes abandoned timeouts. A kernel that deletes them ends earlier than SimPy (1.1).
- "Not granted" must be decided by whether the request is *triggered*, not by what the process was told (1.9). This is the most likely way to leak a unit.
- Leaving `with` before the grant is not free: it creates an event that scans the queue (1.5, 1.6).

**Accidental:** 1.4 is Python's `list.remove` failing on a missing element. To match it, a second cancel has to be an error, but a cancel after the grant must not be. 1.10 exists to help Python's garbage collector.

## 2. Interrupts

| Action | Events created | Priority | When |
| --- | --- | --- | --- |
| `process.interrupt(cause)` | one `Interruption` | urgent | at once |
| `interrupt()` of an ended process, or of the running one | none; raises | | |
| The victim is resumed | none by itself | | when the `Interruption` is processed |
| The victim does not handle it | the victim's `Process` event, failed | normal | when the `Interruption` is processed |

2.1. `interrupt()` schedules an urgent event at the current time and returns; the interrupter goes on with its step. Source: events.py:298. Case: `02_interrupt_tie_interrupter_first`.

2.2. When the interruption is processed, the victim is removed from the callbacks of the event it waits for **at that moment**, and resumed with an `Interrupt`. Source: events.py:300-311. Cases: `02_interrupt_tie_victim_first`, `02_interrupt_twice`.

2.3. The event the victim waited for is not touched. It is processed as usual and can be yielded again; an event with a value still delivers it. Source: events.py:309. Case: `02_interrupt_beats_triggered_event`.

2.4. A pending request stays in its queue. Unless the victim cancels it, it is granted to nobody and the unit is lost. Source: events.py:309. Case: `02_interrupt_pending_request_stays`.

2.5. An interrupt and the awaited event at one instant: the interrupt wins if `interrupt()` is called before the awaited event is *processed*, even if that event is already triggered, because the interruption is urgent. If the awaited event is processed first, the victim has moved on, and the interrupt hits its next wait or, if the victim has ended, raises in the interrupter. For two timeouts this depends on their eids, that is, on which was created first. Source: events.py:298; core.py:172. Cases: `02_interrupt_tie_interrupter_first`, `02_interrupt_tie_victim_first`, `02_interrupt_beats_triggered_event`, `02_interrupt_refused`.

2.6. Several interrupts at one instant are separate events, delivered in the order of the calls. The second is thrown at whatever the victim waits for after handling the first. Source: events.py:298, 309-311. Case: `02_interrupt_twice`.

2.7. If the victim ended while handling an earlier interrupt, the later one is processed and ignored. Source: events.py:304-305. Case: `02_interrupt_ignored_after_death`.

2.8. A process that is interrupted before it has started starts first and gets the interrupt at its first yield: both events are urgent, and the start has the smaller eid. Source: events.py:271, 298. Case: `02_interrupt_before_start`.

2.9. Starts and interrupts of one instant run in the order in which they were scheduled, before all normal events of that instant. Source: events.py:271, 298; core.py:172. Case: `02_interrupt_in_eid_order_with_starts`.

2.10. `interrupt()` raises in the caller, and schedules nothing, if the target has ended or is the running process. A process has ended as soon as its generator returned, even if its `Process` event is still to be processed. Source: events.py:291-295. Case: `02_interrupt_refused`.

2.11. `Interrupt.cause` is the object given to `interrupt()`, or None. Source: exceptions.py:33-36. Case: `02_interrupt_cause`.

2.12. An unhandled interrupt ends the victim as failed. The run stops only when the victim's `Process` event is processed, and only if nobody waits for the victim; other events of the instant come first. Source: events.py:289, 418-427; core.py:206-212. Case: `02_interrupt_unhandled`.

2.13. A victim that was waiting for another process no longer handles that process's failure, which then stops the run. Source: events.py:309; core.py:206. Case: `02_interrupt_orphan_failure`.

2.14. `Process.target` still names the abandoned event while the victim handles the interrupt, and is None after its end. Source: events.py:447. Case: `02_interrupt_target`.

**Traps**

- The victim is detached when the interruption is *processed*, not when `interrupt()` is called. A kernel that detaches at call time gets 2.6 wrong.
- "Ended" (2.10) and "its end has been processed" (section 4) are different moments.
- A wake for an abandoned event must not reach the victim in its new wait. Every wait needs an identity, not only a process number.
- After an interrupt and a new yield of the same event, the victim is last among its waiters (rule 3.3).

## 3. Plain events

| Action | Events created | Priority | When |
| --- | --- | --- | --- |
| `env.event()` | none scheduled | | |
| `succeed(value)`, `fail(exc)`, `trigger(other)` | the event itself | normal | at once, at the current time |
| `env.timeout(d, value)` | the timeout | normal | at once, at now + d |
| Yielding a pending or triggered event | none | | the process is resumed when the event is processed |
| Yielding a processed event | none | | the process goes on in the same step |

3.1. `succeed(value)` puts the event on the schedule at the current time, behind the normal events that are already there for this instant, and returns. Waiters get the value (None by default). Source: events.py:181-184. Case: `03_event_succeed_order`.

3.2. All waiters are resumed within the one event, in the order in which they yielded it. Whatever the first one schedules, even urgent, comes after the last one. Source: events.py:435; core.py:195-198. Case: `03_event_waiters_in_order`.

3.3. A process that left the event and yields it again goes to the end of its waiters. Source: events.py:309, 435. Case: `03_event_rewait_goes_last`.

3.4. Yielding an event that is triggered but not processed suspends the process until it is processed. Yielding a processed event does not suspend: the process goes on in the same step with the value, or with the exception, and nothing else runs in between. Source: events.py:395-436. Cases: `03_event_yield_triggered`, `03_event_yield_processed`.

3.5. A timeout is triggered from its creation. `triggered` says nothing about whether its time has come; `processed` does. Source: events.py:242-245. Case: `03_event_yield_triggered`.

3.6. `succeed()` and `fail()` raise if the event has been triggered, which includes every timeout. `fail()` raises if its argument is no exception, and `trigger()` if its source is still pending. Nothing is scheduled then. Source: events.py:167, 178, 195-198. Case: `03_event_misuse`.

3.7. `fail(exc)` is scheduled like `succeed()`. Each waiter gets its own copy of the exception with the original as its cause. Having one waiting process is enough to defuse the event, whether or not that process handles the exception; if it does not, it fails itself (section 4). Source: events.py:199-202, 403-410. Case: `03_event_fail_waiters`.

3.8. A failed event that is not defused stops the run when it is processed, not when `fail()` is called. The schedule is intact, and another `run()` goes on. Source: core.py:206-212. Case: `03_event_fail_unhandled`.

3.9. Assigning anything to `defused`, even False, defuses the event. Source: events.py:140-144. Case: `03_event_defused`.

3.10. `a.callbacks.append(b.trigger)` makes `b` a copy of `a`: `b` is triggered while `a` is processed and costs one more normal event. A failure is copied, but `a` itself is not defused and stops the run. Source: events.py:159-169. Case: `03_event_trigger_chain`.

3.11. `trigger()` does not check whether its event was triggered already. It overwrites the value and schedules the event again; the second processing stops the run with a TypeError. Source: events.py:167-169; core.py:195-197. Case: `03_event_trigger_overwrites`.

**Traps**

- The three states pending, triggered and processed all matter. Two flags are needed, or one three-valued state.
- Yielding a processed event costs no event, but a condition over a processed event costs one (rule 5.6).
- Waiters are not resumed by one event each. A kernel that schedules a wake per waiter puts other events in between (3.2).

**Accidental:** 3.9 and 3.11. A reimplementation can make 3.11 an error at the call; no model that runs through in SimPy can tell the difference.

## 4. A process as an event

| Action | Events created | Priority | When |
| --- | --- | --- | --- |
| `env.process(gen)` | one `Initialize` | urgent | at once |
| The process returns | its `Process` event, with the return value | normal | at once, at the current time |
| The process raises | its `Process` event, failed | normal | at once, at the current time |

4.1. When a process ends, its `Process` event is scheduled, whether or not anybody waits. Its value is the return value, or None. A waiter is resumed when it is processed, after normal events scheduled before the end. Source: events.py:411-417. Case: `04_process_end_is_event`.

4.2. Waiting for a process whose `Process` event has been processed does not suspend; the value is there at once. Source: events.py:432. Case: `04_process_wait_ended`.

4.3. Between the end and the processing of its event, the process is dead (`is_alive` is False), but waiting for it still suspends. Source: events.py:374-376, 432-435. Case: `04_process_wait_ended_unprocessed`.

4.4. A process that raises ends as a failed event. The exception is thrown into a waiting process and does not stop the run by itself. Source: events.py:418-427, 403-410. Case: `04_process_raises_to_waiter`.

4.5. If nobody waits, the run stops when the failed `Process` event is processed; earlier events of the instant still run. Source: core.py:206-212. Case: `04_process_raises_unwatched`.

4.6. The waiter's copy of the exception is made by calling its type with its arguments. If that call fails, the waiter dies with a TypeError. Source: events.py:408. Case: `04_process_exception_copy`.

4.7. Yielding something that is no event raises straight out of `run()`. The process cannot catch it, stays alive, and is never resumed. Source: events.py:437-445. Case: `04_process_yield_non_event`.

**Traps**

- The end of every process takes a place in the order, also when nobody waits for it yet. Then it matters if somebody starts to wait at that instant (4.3) or if the process failed (4.5).
- `return`, then resumption of the parent, is one event later, not in the same step.

**Accidental:** 4.6 and 4.7 are about Python and have no counterpart in a typed language.

## 5. Conditions

| Action | Events created | Priority | When |
| --- | --- | --- | --- |
| `a \| b`, `a & b`, `AnyOf`, `AllOf` with operands that are not processed | none | | |
| ... the deciding operand is processed | the condition | normal | when that operand is processed |
| ... decided by operands that are processed already | the condition | normal | at once, on construction |
| ... without operands | the condition | normal | at once, on construction |

5.1. A condition attaches itself to each operand and is triggered when the deciding operand is *processed*. It is an event of its own: a process that waits for it is resumed one event later than a process that waits for the operand directly. Source: events.py:548, 603-606. Case: `05_condition_any_cost`.

5.2. AnyOf is decided by the first operand, AllOf when the number of processed operands reaches the number of operands. Source: events.py:608-618. Cases: `05_condition_any_cost`, `05_condition_all_value_order`.

5.3. The value is built when the condition is *processed*. It holds every operand that has been processed by then, in the order in which the operands were written. So AnyOf can deliver several operands. Source: events.py:553, 563-574. Cases: `05_condition_any_same_instant_both`, `05_condition_all_value_order`.

5.4. An operand that is triggered but not processed at that moment is not in the value; looking it up raises. Source: events.py:459-466, 566. Case: `05_condition_any_triggered_operand_missing`.

5.5. An operand given twice counts twice and is listed twice. Source: events.py:544-548. Case: `05_condition_duplicate_operand`.

5.6. If the operands processed before the construction already decide the condition, it is triggered on construction. Yielding it still costs one event. Source: events.py:544-546. Case: `05_condition_processed_operand`.

5.7. A condition without operands is triggered on construction with an empty value, AnyOf included. Source: events.py:530-533. Case: `05_condition_empty`.

5.8. The other operands are not cancelled. Timeouts run on, and requests stay queued and are granted. Source: events.py:576-589. Case: `05_condition_operands_not_cancelled`.

5.9. Conditions nest and are not flattened: `x | y | z` is `(x | y) | z`. Each level between the deciding operand and the outermost condition costs one event. Source: events.py:209-213. Case: `05_condition_nested_cost`.

5.10. The value of a nested condition is flat. It lists the processed leaves in the order in which they were written, never an inner condition, and includes leaves of inner conditions that were not met. Source: events.py:559-567. Case: `05_condition_nested_value`.

5.11. When an outer condition is processed, all inner conditions are detached from their operands. An inner condition that has not fired by then never fires, and a process that waits for it directly waits for ever. That is so even if nobody waits for the outer condition any more. Until the outer condition is processed the inner one counts, though the outer one may be triggered. Source: events.py:571, 585-589. Cases: `05_condition_shared_inner_dies`, `05_condition_fired_inner_survives`, `05_condition_back_to_a_part`, `05_condition_outer_triggered_inner_taken`, `05_condition_dead_inner_with_unit`.

5.12. The first operand that fails makes the condition fail, AllOf too, without waiting for the others. That operand is defused; the waiter gets its exception one event later. Source: events.py:599-602. Case: `05_condition_operand_fails`.

5.13. An operand that fails when the condition is already triggered is not defused and stops the run. This holds for a second failure at the same instant, though the waiter would have handled it, and for a failure long after AnyOf fired. Source: events.py:594-595, 585-587; core.py:206. Cases: `05_condition_two_failures`, `05_condition_late_failure`.

5.14. Interrupting a process that waits for a condition does not dissolve the condition. It goes on collecting, fires later and resumes nobody. The process can yield it again, and if it is over by then goes on at once with its value. Source: events.py:309, 431-436. Cases: `05_condition_interrupted`, `05_condition_collects_while_away`, `05_condition_back_to_a_part`.

**Traps**

- The value is a snapshot at the processing of the condition, not at its triggering (5.3). A reimplementation that notes the winner when the condition fires reports too few operands.
- "In the result" means processed, not triggered (5.4). Together with 5.8 this gives the lost units and items of rules 1.9 and 9.6.
- Constructing a condition over a finished operand and yielding it lets other events run first (5.6).

**Accidental:** 5.11 is a side effect of code that breaks reference cycles. To match it, detach recursively when the outer condition is processed. 5.13 looks like an oversight for failures at the same instant; to match it, defuse an operand only if it is the one that makes the condition fail.

## 6. PriorityResource

| Action | Events created | Priority | When |
| --- | --- | --- | --- |
| `request(priority)`, a unit is free and it is the head | the `Request` | normal | at once |
| `request(priority)`, a unit is free and another is the head | the head's `Request` | normal | at once, in the newcomer's call |
| `request(priority)`, no unit is free | none | | |
| `release(req)` | one `Release` | normal | at once |
| ... a unit is free and somebody waits | the head's `Request` | normal | when the `Release` is processed |
| `cancel()` | none | | |

6.1. The queue is sorted by the key `(priority, time of the request, not preempt)`, smaller first, and by the order of the calls among equal keys. A smaller number is a better priority. To insert, put the new request behind all requests whose key is not greater. Source: resources/resource.py:135, 155-165. Cases: `06_priority_queue_order`, `06_priority_preempt_flag_orders_ties`.

6.2. The `preempt` flag never preempts here, but it counts in the key: at the same priority and the same time, `preempt=True` (the default) goes before `preempt=False`. Source: resources/resource.py:135. Case: `06_priority_preempt_flag_orders_ties`.

6.3. A free unit goes to whoever calls `request()` first, at call time. A better request made later at the same instant waits. Source: resources/base.py:55; resources/resource.py:213-217. Case: `06_priority_queue_order` (a before b).

6.4. `release()` frees the unit at once; the queue is scanned when the `Release` event is processed. A request made in between enters the queue at its sorted place and scans it at once. If it is the best, it gets the unit and overtakes those who waited. If it is not, its call grants the unit to the head. Source: resources/base.py:53-55, 105. Cases: `06_priority_newcomer_overtakes`, `06_priority_newcomer_serves_head`.

6.5. A scan grants at most one request. Two units released in one step are granted by two `Release` events. Source: resources/resource.py:213-217; resources/base.py:239-240. Case: `06_priority_one_grant_per_trigger`.

6.6. A process that yields its release is resumed after the next grant has been triggered and before it is processed. Source: resources/base.py:105-106. Case: `06_priority_yield_release`.

6.7. Cancelling removes the request from the queue and has no other effect. Source: resources/base.py:80-81. Case: `06_priority_cancel`.

**Traps**

- Whoever is granted in a call to `request()` is the head of the queue, not necessarily the caller (6.4).
- The unit is free between the release and its event. "Free" and "somebody waits" can both be true.
- Ignoring the flag, as the docstring suggests, gives a different order for ties (6.2).

## 7. PreemptiveResource

| Action | Events created | Priority | When |
| --- | --- | --- | --- |
| The head request preempts a user | the victim's `Interruption`, then the winner's `Request` | urgent, then normal | at once, in the scan |
| The victim leaves its `with` | one `Release` that frees nothing | normal | when the `Interruption` is processed |
| Everything else | as for `PriorityResource` | | |

7.1. When a scan tries the head of the queue, no unit is free, and the request has `preempt=True`, the user with the greatest key is the candidate. The key is the one of rule 6.1. The candidate is preempted if its key is strictly greater than the key of the request. Source: resources/resource.py:275-291. Cases: `07_preempt_worst_key_loses`, `07_preempt_equal_priority_waits`.

7.2. The key contains the time of the *request*, not of the grant. Among users of one priority the latest to ask loses. Source: resources/resource.py:132-135, 280. Case: `07_preempt_request_time_decides`.

7.3. Among users with entirely equal keys the one granted first loses. Go through the users in the order of their grants and replace the candidate only if a key is strictly greater. Source: resources/resource.py:215, 280. Case: `07_preempt_tie_first_granted`.

7.4. At the same priority a later request does not preempt. At the same priority *and the same instant*, a request with `preempt=True` does preempt a user whose request had `preempt=False`. Source: resources/resource.py:135, 281. Cases: `07_preempt_equal_priority_waits`, `07_preempt_equal_priority_same_instant`.

7.5. `preempt=False` only keeps this request from preempting others. It gives its holder no protection. Source: resources/resource.py:278. Case: `07_preempt_flag_false`.

7.6. Order at the instant of preemption, all within the scan: the victim is removed from the users; its interruption is scheduled; the winner becomes a user and its grant is scheduled. So the victim handles the interrupt before the winner is resumed, and the number of units in use never changes. Source: resources/resource.py:282-291, 213-217. Case: `07_preempt_event_order`.

7.7. The victim gets an `Interrupt` whose cause has `by` (the process that made the winning request), `usage_since` (the time at which the victim's grant was *triggered*) and `resource`. Source: resources/resource.py:51-63, 284-288, 216. Cases: `07_preempt_event_order`, `07_preempt_before_grant_seen`.

7.8. The victim's request is gone; it is not queued again. Releasing it afterwards frees nothing (but see 1.6). A new request carries the current time and goes behind waiting requests of the same priority. Source: resources/resource.py:282, 132. Cases: `07_preempt_event_order`, `07_preempt_victim_requests_again`.

7.9. The victim is interrupted wherever it waits. If it waits for another resource, that request stays pending. Source: resources/resource.py:283; events.py:309. Case: `07_preempt_victim_waiting_elsewhere`.

7.10. A user whose grant has not been processed can be preempted. It gets the interrupt while it waits for its request, and never sees the grant; the grant event still exists. Source: resources/resource.py:280-289; events.py:298. Case: `07_preempt_before_grant_seen`.

7.11. A victim whose work ends at the same instant is preempted if its timeout has not been processed yet. Source: events.py:298; core.py:172. Case: `07_preempt_tie_with_finish`.

7.12. Only the head of the queue is tried. A preempting request behind a better one with `preempt=False` does not preempt, even if some user is worse than it. Source: resources/base.py:230-240. Case: `07_preempt_blocked_behind_head`.

7.13. When such a request has become the head, it preempts in the next scan, whatever causes the scan: an unrelated request, or a `Release` that frees nothing. A scan ends after one grant, so becoming the head is not enough. Source: resources/base.py:55, 105, 239-240. Cases: `07_preempt_late_by_unrelated_request`, `07_preempt_noop_release_triggers`.

7.14. If the victim cannot be interrupted, because it has ended without releasing or because it is the *running* process, the error comes out of the call that caused the scan. By then the victim's unit is free, and the preempting request stays queued without having been granted. The running process need not be the one that made the preempting request. Source: resources/resource.py:282-283; events.py:291-295; resources/base.py:53-55. Cases: `07_preempt_refused_interrupt`, `07_preempt_refused_when_victim_runs`.

**Traps**

- Preemption is part of the scan, not of `request()`. It can happen in somebody else's call or in the processing of a `Release` (7.13).
- The victim loses the unit at call time but learns of it later. A step that runs in between, or the victim's own handler, must not free the unit a second time (7.6, 7.8). In simpulse the victim still holds its linear `Unit` value then.
- The victim's `Release` is processed after the winner's grant and scans the queue once more (1.6).

**Accidental:** 7.4, second half; 7.13; and 7.14, which leaves the resource in a damaged state. To match 7.14, remove the victim from the users before checking whether it can be interrupted, and leave the request in the queue.

## 8. Container

| Action | Events created | Priority | When |
| --- | --- | --- | --- |
| `put(n)` | every put at the head of the queue that fits | normal | at once |
| `get(n)` | every get at the head of the queue that can be met | normal | at once |
| A `ContainerPut` is processed | every get at the head of the queue that can be met | normal | then, before the producer is resumed |
| A `ContainerGet` is processed | every put at the head of the queue that fits | normal | then, before the consumer is resumed |
| `cancel()` | none | | |

8.1. A put or get changes the level when it is triggered, not when it is processed. Source: resources/container.py:112-126. Case: `08_container_put_then_get`.

8.2. A put does not serve waiting gets at call time. They are served when the put's event is processed, before the producer is resumed; their own events follow. The same holds with put and get exchanged. Source: resources/base.py:54, 105. Cases: `08_container_put_then_get`, `08_container_large_put_blocks`.

8.3. The value of both events is None. Source: resources/container.py:115, 123. Case: `08_container_put_then_get`.

8.4. Both queues are first come, first served, and the first entry that cannot be served blocks all behind it. A large get does block smaller ones, even new ones that the level could serve. Source: resources/base.py:239-240, 279-280. Cases: `08_container_large_get_blocks`, `08_container_large_put_blocks`.

8.5. One scan serves as many entries as it can from the head. Source: resources/container.py:116, 124. Case: `08_container_one_put_serves_many`.

8.6. A new get scans the queue from the head. After a `put()` and before its event is processed, the call of a new get serves the older gets first. Source: resources/base.py:104-106. Case: `08_container_newcomer_serves_older`.

8.7. Cancelling the blocking entry does not start a scan. Those behind it wait for the next call or event that scans their queue. Source: resources/base.py:131-132. Case: `08_container_cancel_does_not_retry`.

8.8. A triggered get cannot be undone. If its process is interrupted before the event is processed, the amount is gone. Leaving `with container.get(n)` only cancels; it puts nothing back, before or after. Source: resources/base.py:111-118, 131. Case: `08_container_interrupted_get_loses_amount`.

8.9. A put fits if `capacity - level >= amount`, evaluated in that form. Source: resources/container.py:113. Case: `08_container_room_is_a_subtraction`.

8.10. A put that exceeds the capacity is accepted and blocks the put queue for ever. Source: resources/container.py:30-35, 113. Case: `08_container_put_larger_than_capacity`.

8.11. An amount must be greater than 0, the capacity must be greater than 0, and `0 <= init <= capacity`; otherwise the call raises and nothing is queued. The default capacity is infinite and the default `init` is 0. NaN and infinity pass the check on the amount: NaN is never served, and `put(inf)` followed by `get(inf)` in a container without a limit leaves a level of NaN, with which nothing is served any more. Source: resources/container.py:30, 47, 72-83, 113, 121. Cases: `08_container_invalid_arguments`, `08_container_one_put_serves_many` (defaults), `08_container_infinite_amount`.

**Traps**

- Unlike a `Resource`, one event can serve several waiters here (8.5).
- `level + amount <= capacity` gives other results in floating point (8.9). The level itself must be updated by one addition or subtraction per served entry, in the order of service.
- After a cancel, an entry can sit at the head although it could be served (8.7). A reimplementation that rescans on cancel is earlier than SimPy. This looks accidental.

## 9. Store, FilterStore, PriorityStore

| Action | Events created | Priority | When |
| --- | --- | --- | --- |
| `put(item)` | the put at the head of the queue, if there is room | normal | at once |
| `get()` | the get at the head of the queue, if there is an item | normal | at once |
| `FilterStore.get(filter)` | every waiting get that finds an item | normal | at once |
| A `StorePut` is processed | one waiting get; in a `FilterStore`, every get that finds an item | normal | then, before the producer is resumed |
| A `StoreGet` is processed | one waiting put, if there is room | normal | then, before the consumer is resumed |
| `cancel()` | none | | |

9.1. Items leave a `Store` in the order in which they entered. The item enters when its put is triggered and leaves when a get is triggered; it is the value of the get. Source: resources/store.py:104-113. Case: `09_store_fifo`.

9.2. A scan serves at most one put or get. Two puts in one step serve two waiting gets by two events. Source: resources/store.py:108, 113; resources/base.py:279-280. Case: `09_store_one_get_per_trigger`.

9.3. A put into a full store waits outside. A get makes room at call time, but the waiting put enters only when the get's event is processed. Source: resources/base.py:105. Case: `09_store_full`.

9.4. The put queue is first come, first served in all three stores. In a `PriorityStore` a better item does not overtake a waiting put. Source: resources/store.py:137; resources/base.py:158-164. Case: `09_prioritystore_blocked_puts_fifo`.

9.5. Cancelling a waiting put withdraws its item. Source: resources/base.py:80-81. Case: `09_store_cancel_put`.

9.6. A triggered get has taken its item. If its process has left because of an interrupt, or was told only of a time limit that ended at the same instant, the item is lost to the store; `with store.get()` does not put it back. A program that kept the get still finds the item in it: yielding it again returns the item at once. Source: events.py:566, 431-436; resources/base.py:117, 131. Cases: `09_store_renege_loses_item`, `09_store_get_served_while_away`, `08_container_interrupted_get_loses_amount`.

9.7. In a `FilterStore`, a get that finds no item does not block the gets behind it. It keeps its place. Source: resources/store.py:196-204. Case: `09_filterstore_head_does_not_block`.

9.8. Each scan of a `FilterStore` tries all waiting gets from the oldest to the newest. Each tests the items from the oldest on and takes the first that matches. Items taken by earlier gets are no longer there for later ones. Source: resources/base.py:270-280; resources/store.py:199-204. Case: `09_filterstore_scan_order`.

9.9. One scan of a `FilterStore` can serve several gets. After two puts in one step, the first event serves both waiting gets. Source: resources/store.py:204. Case: `09_filterstore_serves_all_in_one_trigger`.

9.10. The chosen item is removed by equality: the first item that is *equal* to it goes. Source: resources/store.py:201. Case: `09_filterstore_removes_by_equality`.

9.11. Filters are evaluated only in a scan. A change of anything else that a filter depends on is not noticed. Source: resources/base.py:54, 106. Case: `09_filterstore_state_change_unnoticed`.

9.12. A `PriorityStore` hands out the smallest item at the moment of the scan. An item put later in the same step can be the one that the first put's event delivers. Source: resources/store.py:150-159. Case: `09_prioritystore_smallest_at_processing`.

9.13. Items of equal priority do not leave in the order of arrival. The order is fixed by the heap algorithm below. Source: resources/store.py:152, 158. Case: `09_prioritystore_ties_not_stable`.

9.14. A `PriorityItem` is compared by its priority alone, smaller first. The get returns the whole `PriorityItem`. Source: resources/store.py:116-134. Case: `09_prioritystore_priority_item`.

9.15. The capacity must be greater than 0; the default is infinite. Source: resources/store.py:79-81. Cases: `08_container_invalid_arguments`, `09_store_fifo` (default).

**The heap of a PriorityStore.** To match ties, use these two operations on a list `h`, with `<` on priorities and nothing else:

```
push(x):  append x; raise(last index, x)

pop():    x = remove the last element; if h is now empty, return x
          result = h[0]; pos = 0
          while pos has a left child:
              c = left child; if c has a right neighbour r and not h[c] < h[r]: c = r
              h[pos] = h[c]; pos = c
          raise(pos, x); return result

raise(pos, x):  while pos > 0 and x < h[parent(pos)]:  h[pos] = h[parent(pos)]; pos = parent(pos)
                h[pos] = x
```

`parent(p) = (p - 1) / 2` rounded down, left child `2p + 1`. Two details matter: with equal children the *right* one moves up, and `pop` goes all the way down to a leaf before it raises `x`, instead of stopping as soon as `x` fits. This description was compared with SimPy's stores on 20,000 random sequences (612,405 operations, 4 priorities), including the whole list after every operation, without a difference.

**Traps**

- A `Store` serves one get per event, a `FilterStore` all it can (9.2, 9.9). Code shared between the two has to keep that apart.
- A stable priority queue is better behaved and does not match (9.13). A model that needs a stable order puts a counter into the priority; that works the same in both.
- A lost item (9.6) is the counterpart of the lost unit of rule 1.9, but `with` does not repair it.

**Accidental:** 9.10 is Python's `list.remove`. It matters only if different items can be equal; to match it, look for the first equal item after choosing. 9.13 follows from heapq.

## 10. Environment

| Action | Events created | Priority | When |
| --- | --- | --- | --- |
| `run(until=<number>)` | one stop event at that time | urgent | at once, when `run` is called |
| `run(until=<event>)` | none | | |
| The run stops at its `until` | the same event again, at the current time | -1 | when it is processed |
| `run()` | none | | |

10.1. `run(until=event)` attaches its stop as one more callback at the end of the event's callbacks and returns the event's value. Waiters that were attached before the call have been resumed when it returns. Later ones, among them every process that started to wait during this run, have not. Source: core.py:250, 197-204. Case: `10_env_until_event`.

10.2. After a stop, the event is put back on the schedule with priority -1 at the current time with the callbacks that were not run. The next `run()` or `step()` processes it before everything else, urgent events included. This also happens when no callbacks are left, and with the stop event of a number; `peek()` is then the current time. Until then `event.processed` is False. Source: core.py:199-204. Cases: `10_env_until_event`, `10_env_until_number_leaves_event`.

10.3. `run(until=t)` with a number stops before the normal events of `t`. `run(until=env.timeout(d))` stops in the order of its eid among them. Source: core.py:240-244; events.py:245. Case: `10_env_until_timeout_differs_from_number`.

10.4. If the event has been processed before the call, `run` returns its value and processes nothing. If it had failed, the exception is returned, not raised. Source: core.py:246-248. Case: `10_env_until_processed_event`.

10.5. If the event fails during the run, `run` raises the original exception, even if a waiter handled it. The event is not put back, and waiters attached after the call are never resumed. Source: core.py:84-87, 199. Case: `10_env_until_failed_event`.

10.6. If the schedule runs empty before the event is triggered, `run(until=event)` raises RuntimeError. `run()` returns None. Source: core.py:257-264. Case: `10_env_until_event_never`.

10.7. `run(until=t)` raises unless `t` is later than the clock. A negative delay raises. Source: core.py:235-238; events.py:236-237. Case: `10_env_bad_times`.

10.8. `peek()` is the time of the next entry of the schedule, abandoned events included, or infinity. `step()` on an empty schedule raises `EmptySchedule` and leaves the clock alone. Source: core.py:174-191. Case: `10_env_peek_and_step`.

10.9. `active_process` is the process whose code runs, and None in callbacks and outside a run. A request notes it as its owner, and this is who is interrupted when it is preempted. Source: core.py:122-124; events.py:393, 448; resources/base.py:51; resources/resource.py:283. Cases: `10_env_active_process`, `07_preempt_late_by_unrelated_request`.

10.10. There is no `env.exit()`. A process ends by returning, and `run(until=process)` returns its value. Source: events.py:411-415. Case: `10_env_no_exit`.

**RealtimeEnvironment** (rt.py; described from the source, not run). It is an `Environment` whose `step()` waits before it processes an event, and it changes nothing about the order. The event at simulated time `t` is due at `real_start + (t - initial_time) * factor` seconds on the monotonic clock (rt.py:74). `step()` sleeps until then, in a loop, and processes the event (rt.py:85-91). With `strict=True`, the default, it raises RuntimeError if it is already more than `factor` seconds late (rt.py:76-80). `sync()` sets `real_start` to the present (rt.py:58); it does not move `env_start`, so it is meant to be called before the run. An empty schedule raises `EmptySchedule` as usual (rt.py:71-72).

**Traps**

- Between the two parts of a run the `until` event counts as not processed, and the waiters that were attached after the call have not been resumed. The next run resumes them before anything else, with priority -1 (10.2), which is where they would have been resumed without the stop: the run as a whole is the same as one run (checked on 1 January 2027 with waiters that spawn, interrupt and wait in conditions). An earlier version of this page said that the order changes.
- `run(until=process)` returns before processes that began to wait for the same process during the run have been told (10.1).

**Accidental:** the return of an exception in 10.4 and the lost waiters of 10.5.

## Open points

### Where the documentation and the source disagree

The first group is about docstrings of 4.1.2, the second about the online guides, read on 30 December 2026.

| Text | Source |
| --- | --- |
| `PriorityRequest.preempt`: "PriorityResource ignores this flag" (resources/resource.py:130) | It is part of the sort key (6.2). |
| `Process.target`: None while the process is being interrupted (events.py:362) | It is still the abandoned event (2.14). |
| `Event.trigger`: returns the event itself (events.py:161) | It returns nothing (events.py:167-169). The online guide is right here. |
| `Event.defused`: set it to True (events.py:134-137) | Any value defuses (3.9). |
| `Condition.all_events`, `any_events`: count *triggered* events (events.py:610, 616) | They count processed ones (5.1). |
| `Environment.run`: steps until the event "has been triggered" (core.py:221) | Until it is processed, and until its earlier callbacks have run (10.1). |
| `Interrupt`: all concurrent interrupts are thrown into the process (exceptions.py:21) | Not those that come after its end (2.7). |
| `ContainerGet`: triggered once there is enough in the container (resources/container.py:39) | Not while an earlier get is blocked (8.4), and not before the next scan (8.7). |
| Guide "Environments": `run(until=env.timeout(5))` at time 0 is the same as `run(until=5)` | Only if no normal event for 5.0 was scheduled before that timeout (10.3). |
| Guide "Events": a condition's value has an entry for each triggered event | For each processed one (5.4). |

### Not settled here

- **Suspected bugs.** The places that look like defects of SimPy, as opposed to mere surprises, are collected in [simpy-suspected-bugs.md](simpy-suspected-bugs.md) for checking against SimPy's issue tracker.
- **What to copy.** The parts marked "accidental" need a decision each: match SimPy, or differ and say so. The differential tests must then avoid or allow for the difference. The candidates with effects in ordinary models are 5.11, 5.13, 7.4, 7.13, 8.7 and 9.13.
- **`run_until(now)`.** simpulse allows it on purpose (docs/spec.md, section 3.5); SimPy refuses it (10.7). A model stopped and resumed in SimPy also carries the -1 event of 10.2.
- **Not covered by a case:** a request made outside any process and then preempted (its `proc` is None, so `interrupt` has no target; resources/resource.py:283); conditions over events of two environments (events.py:536-540); `env.schedule()` called by a model with its own priority or delay; `simpy.util.start_delayed`; delays that are not a number (`delay < 0` is False for NaN, events.py:236); subclasses of the resource classes; and items of a `PriorityStore` whose comparison raises.
- **Python version.** The logs were made with Python 3.11. Rule 9.13 depends on CPython's `heapq` and 7.3 on `max()` returning the first maximum. The texts of a few Python errors appear in the logs and could change with the version.
