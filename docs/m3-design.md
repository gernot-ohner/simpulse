# M3 design: waits, interrupts, signals, conditions, and the types built on them

30 December 2026. Base: M2. Compared with SimPy 4.1.2.

Numbers in brackets, as in (1.5), are the rules of `docs/simpy-semantics.md`, each of which has source lines and a case that runs in SimPy. The policy for M3 is to match SimPy event for event, accidental behaviour included, wherever simpulse has the construct. Where it has none, section 6 says so.

## 1. The idea

In SimPy a process waits for exactly one event, its target. Events exist independently of who waits for them: a process that stops waiting is taken off the event's callback list, and the event happens anyway.

In simpulse a process asks for things in a step and is woken for each. M3 keeps that and gives every request for a wake a name, the **ticket**. A ticket names an event; a **link** says who hears of it: the process itself, conditions the ticket is part of, or nobody. All of M3 is operations on links (`link.blood`).

```
pub struct Ticket { .. }                      // Copy, Eq
pub fn Sim.hold(mut sim, pid: u64, delay: f64) -> Ticket
pub fn Sim.request(mut sim, r: ResourceId, pid: u64) -> Ticket
pub fn Sim.cancel(mut sim, t: Ticket) -> bool      // withdraw the wait; false if it is too late
pub fn Sim.leave(mut sim, t: Ticket) -> bool       // give a request up in any state
pub fn Sim.rejoin(mut sim, t: Ticket) -> bool      // wait for it again; false if it is over
pub fn Sim.happened(sim, t: Ticket) -> bool        // SimPy's `processed`
pub fn Sim.collect_for(mut sim, t: Ticket) -> Option<Unit>
```

**How a link is stored.** Every process has an epoch. A wait of the process itself stores the epoch at which it was made; the wait counts only while the process still has that epoch. An interrupt, or the end of the process, raises the epoch, which detaches all its waits in one step without a list of them. A member of a condition stores the condition instead. The link of a hold is kept beside the calendar slot of its event; other waits have a record of their own.

## 2. Mapping

| SimPy | simpulse | Wake |
| --- | --- | --- |
| `yield env.timeout(d)` | `sim.hold(pid, d)` | `Held { ticket }` |
| `yield res.request()` | `sim.request(r, pid)` | `Granted { resource, ticket }` |
| `req.cancel()` | `sim.cancel(t)` | |
| leaving `with res.request()` | `sim.leave(t)`, or `sim.release(move unit)` once collected | |
| `p.interrupt(cause)` | `sim.interrupt(p, cause)` | `Interrupted { cause, by }` |
| `yield` the same event again | `sim.rejoin(t)` | as before |
| `env.event()`, `e.succeed(v)`, `yield e` | `sim.add_signal()`, `sim.fire(s, v)`, `sim.wait(s, pid)` | `Signalled { signal, value, ticket }` |
| `return v`, `yield p` | `sim.end(pid, v)`, `sim.await_end(p, pid)` | `Ended { process, value, ticket }` |
| `a \| b`, `a & b` | `sim.any_of(pid, [a, b])`, `sim.all_of(pid, [a, b])` | `Met { ticket }` |
| `e.processed`, `e in result` | `sim.happened(t)` | |

### Giving a wait up

**A hold.** SimPy cannot withdraw a timeout; an abandoned one happens and moves the clock (1.1). A hold that is merely left behind, by an interrupt or because its condition is over, does the same here. `sim.cancel(hold)` goes beyond SimPy: it takes the event off the list, so `Report.now` is not the time of a timer that nobody waited for. The sequence number the hold took stays taken, so no other event changes its place. A model that must end at SimPy's time does not call it.

**A request.** SimPy has two ways to give one up, and both exist:

| The request is | `sim.cancel` = `cancel()` | `sim.leave` = leaving `with` (1.5) |
| --- | --- | --- |
| queued | leaves the queue, no event (1.2) | leaves the queue; a release event serves the queue once (1.6) |
| granted, the process not told yet | `false`, nothing happens (1.3) | the unit is free at once, a release event serves the next, the wake never comes |
| delivered, not collected | `false` | as above |
| collected or given up | `false` | `false` |

When patience ends at the instant of a release, the request can be granted without the process knowing (1.9). In SimPy `cancel()` then loses the unit. Here a unit is linear and must reach somebody: after `cancel` has returned `false`, the `Granted` wake still comes, and the process collects the unit and gives it back. A SimPy program that does the right thing yields the request once more and releases it; the differential test compares exactly that. With `leave` there is nothing to think about, so models should prefer it.

A second `cancel()` of a queued request is a Python error in SimPy (1.4) and `false` here. No program that runs through can tell the difference.

A ticket carries its owner. Using another process's ticket is the model error `NotYourTicket`.

### Who names the process (OPEN-13)

The parameter stays, and it is checked: inside a step, a pid other than that of the running process is the model error `ActsForOther`. SimPy has no way to make another process wait, and no model in the repository does it. Every M2 call keeps compiling, and the silent mistake that OPEN-13 describes is gone. `fire`, `interrupt`, `cancel` and `release` take no pid of the caller; the kernel knows it.

### Interrupts

`sim.interrupt(target, cause: f64)` makes an urgent event (2.1). When it is processed, not before, the target is taken away from what it waits for at that moment and woken (2.2). `by` is `.None` for an interrupt from outside a step. Several interrupts arrive in the order they were sent (2.6), and one that finds its target ended is dropped (2.7). Interrupting an ended process or oneself is an error (2.10): `EndedProcess`, `SelfInterrupt`.

What becomes of the target's waits:

- Holds, signals, ends of processes and conditions are **detached** (2.3). They happen later and wake nobody. `sim.rejoin(t)` is SimPy's second `yield t`; if the event is over it returns `false`, and the process goes on in the same step (3.4).
- A **request stays in the queue and stays the process's own**. In SimPy it stays queued too, and a process that neither leaves the `with` block nor yields it again is granted a unit that nobody gives back (2.4). Here the grant arrives as `Granted` all the same. So a model leaves the request (`with`) or simply goes on waiting (a second `yield req`), and one that forgets gets `UncollectedGrant` where SimPy leaks. There is one visible difference: a process that waits for something else in between hears of the grant then, not when it yields the request again.

A held unit is in the process's state, so the compiler makes the arm that handles the interrupt say what happens to it.

### Signals

`fire` makes one normal event (3.1), and the kernel steps all waiters while it processes that event, in the order they began to wait, with nothing in between (3.2). One that rejoins goes to the end of the line (3.3). `sim.wait` on a signal whose event has been processed steps the process again as soon as its step returns, without an event (3.4); if the signal has only been fired, the process waits for the event like everybody else. Firing twice is the model error `FiredTwice` (3.6).

### The end of a process

A SimPy process is an event that happens when its generator returns. A state machine says `sim.end(pid, value)` in its last step instead. The process counts as ended from then on (2.10), and its end is a normal event that the kernel makes after that step, whether or not anybody waits (4.1, 4.3). An ended process is never woken again; a request it left behind is an `UncollectedGrant` when it is granted, and asking for a wait is `EndedProcess`. Its last state stays until `Model.finish` closes it, unless the process type says that nobody can tell (`closes_quietly`, section 7). `end` can be called from outside, `m.sim.end(pid, value)`, and then makes the end event at once. SimPy has no such call. A process that has not started yet never starts then, as in SimPy when its generator is closed before that (case `04_process_stopped_before_start`; there the end event is made only when the start event is processed). An interrupt before the start does not prevent the start: it is the younger of two urgent events. A process that never calls `end` is alive for `await_end` and `interrupt`; M2 models need no change.

### Conditions

`any_of` and `all_of` take tickets and return a ticket. The members then report to the condition and no longer wake the process. When the condition is decided it makes a normal event of its own, so the process is woken one event later than the member that decided it, and what happens in between counts (5.1, 5.3). On `Met` the process asks `sim.happened(t)` about each member; that is SimPy's `t in result`, and false for a request that is granted but not processed (5.4). Nothing is cancelled (5.8). Members that are over already count at once, and the condition still costs its event (5.6). simpulse cannot tell a wait that has happened from one that was given up, so a request that was cancelled in the queue counts too, where in SimPy it never happens; one without members is met at once (5.7). A ticket given twice is met by one event, as in SimPy (5.5).

Conditions nest, at one event for each level (5.9). When an outer condition is processed, the inner ones that have not fired never will, even if somebody waits for them (5.11); the kernel finds this out when a member of the inner condition happens, by looking at the conditions above it. A condition that died this way is never said by `happened` to have been met, even when its record has been used again (section 7). An interrupt detaches the process and leaves the condition alone (5.14). The process may go back to it with `rejoin`, wait for one of its members alone, an inner condition too, use members in a new condition, and do all of this one after the other.

A ticket can be in several conditions, as in `(a & b) | (a & c)` (case `05_condition_shared_operands`). They hear of it in the order in which it joined them, and the process, if it waits for the ticket itself, after them. Most tickets have one listener, so the link is one number; a ticket in more than one condition has a chain of small records behind it (`Fork`), which are used again as soon as the conditions are over. Waiting for a signal is different, because its waiters are told in the order in which they came, whoever they belong to: such a ticket has one place in the line for each condition and one for the process.

As in SimPy, a condition that the process has turned away from is still alive. If it is met first, it kills its inner conditions, even one that the process has gone back to (case `05_condition_back_to_a_part`). `sim.cancel(condition)` prevents that, and SimPy has no such call: a condition that is given up before it is decided does nothing any more, and its inner conditions live on. If it has been decided, its event is on the list, and the inner ones die when that is executed (case `05_condition_outer_triggered_inner_taken`). A process can also wait for a condition that is dead. As in SimPy it waits until an interrupt gets it out, and what the condition has collected is still there then (case `05_condition_dead_inner_with_unit`).

A request that is granted inside a condition keeps its unit on the ticket until `sim.collect_for(t)`, and an item waits for `sim.collect_item(t)`. A request that lost an `any_of` is again the process's own: leave it or be woken by it. Reneging is then

```
.Asking { .. } => { let ask = sim.request(r, pid); let limit = sim.hold(pid, patience)
                    sim.any_of(pid, [ask, limit]); State.Waiting { ask, limit } }
.Waiting { ask, limit } => match sim.collect_for(ask) {
    .Some(unit) => { sim.cancel(limit); .. }
    .None => { sim.leave(ask); .. } }
```

Without `any_of`, a process may keep both tickets itself and give the other up when one wake comes. That is one event faster than SimPy's `req | timeout` and orders simultaneous events differently. The differential test has both forms; for the direct one the SimPy side uses a small event class that resumes the process from the first callback.

### What a condition has collected

In SimPy a condition lives as long as somebody holds the object, and so do the unit and the item in its value. A process can be interrupted in `both = req & get`, pause, and yield `both` again an hour later; whatever came in the meantime is there, and none of it disturbed the pause (cases `05_condition_collects_while_away`, `09_store_get_served_while_away`). There is no reference counting here, so the rule is about what the process does:

1. As long as the process waits for a condition, what arrives stays with the tickets.
2. After an interrupt it still does, and nothing that arrives for the condition wakes the process. That includes the condition itself, which can be met while the process is away, and a request that lost it and is granted later (case `05_condition_loser_granted_while_away`).
3. The process comes back with `rejoin`. If the condition is still to come, rule 1 holds again. If it is over, `rejoin` returns `false`, and now the process has been told.
4. The process has been told of a condition when it gets `Met`, when `rejoin` returns `false`, or when it cancels the condition. What it does not collect, or `leave`, in that step is lost: a unit goes back and is an `UncollectedGrant`, an item is dropped.
5. When the process ends, everything that is still kept for it is lost in the same way. So are the units kept for a process that waits for nothing when the model finishes, because it cannot come back. A process that still waits for something could, and is no mistake.

A get that nobody hears of, because an interrupt took the process away from it or its condition was over before, keeps its item in the same way: `rejoin` returns `false` and `collect_item` has it.

One call is about the ticket and not about the condition. `cancel` of a request or a get that has been served returns `false`, and the kernel notes that the process does not want it: the grant wakes the process even if it is away from its condition, so that it can give the unit back, and an item is dropped when nobody hears of it. In SimPy the item could still be had from the get that was cancelled; no sensible program asks for it.

The price is memory. A process that is interrupted again and again and never goes back to its conditions, cancels them or ends keeps a record of each unit and each item that came for it, and of each condition that has one. `sim.cancel(condition)` lets go of them. This is the one kind of record that a long run can still pile up (section 7).

## 3. What the traces show

The trace has one line for each wake: kinds 1 start, 2 held, 3 granted, 4 interrupted, 5 signalled, 6 ended, 7 met, 8 preempted, 9 filled, 10 drawn, 11 stored, 12 got. `detail` is the signal, the ended process, or for an interrupt the pid of the sender plus one (0: from outside), for a preemption the pid of the winner. Events that wake nobody are not written, as for releases in M2. The differential log gets an entry for every wake of a process and for every action, so that the order of all steps is compared and not only that of grants. New operations: `race` (request and hold, first wake cancels the other), `interrupt`, `fire`, `wait`, `await end`, `either` (`request | timeout`), `both` (`signal & timeout`, or that `| timeout`), `pair` (two requests at once). An interrupted process gives its wait up, in either way, or goes back to it, depending on the cause.

The models without rivals also have two or three *knotters* and a process that interrupts them (`differential/knots.blood`, class `Knot` in `model.py`). A knotter keeps what it asks for, old tickets included, and ties random conditions out of it: conditions in conditions, one ticket in several, members that are over, requests, gets and fills inside an inner condition. After an interrupt it goes back to the condition, to one of its members or to an older one, at once or after a pause, or ties a new one. On the library as it was reviewed (43902dd), 228 of the first 1,000 of these models differ from SimPy.

## 4. What the later types stand on

`Sim` owns everything, so each type has its field there: `ranked`, `containers` and `stores`, lists of a struct that is declared in the type's own file. These fields, the wakes, the model errors, the trace kinds and the calls between the files exist. The types are built on them in `priority.blood`, `container.blood` and `store.blood`.

**An ask (`ask.blood`)** is anything a process can ask a resource, a container or a store for. It has a serial number, an owner, a kind (`Unit`, `Fill`, `Draw`, `Store`, `Get`), the index of its object, a state and a link. Tickets, `cancel`, `rejoin`, conditions, interrupts, `unfinished` and the trace work on asks of every kind and are tested with asks that a test serves by hand (`skeleton_tests.blood`). What only one kind needs, such as an amount, belongs in the queue of the type. Two functions are all that a type needs:

```
priv fn new_ask(mut sim, kind: AskKind, object: u64, pid: u64) -> Ticket   // queued; call may_wait first
priv fn serve(mut sim, slot: u64)                                          // served: makes the event
```

`cancel` marks a queued ask `Cancelled` and leaves it in the queue. Whoever scans a queue has to skip such an ask, wherever it stands, and call `free_ask` on its slot when it drops it; `grant_next` in `resource.blood` shows how. It must not count as the head of the line in the meantime. A cancelled ask makes no event and starts no scan (1.2, 6.7, 8.7).

**Units and the other results differ.** The grant of a unit always reaches the process, because a unit must not be lost. An operation on a container or a store behaves as in SimPy: if its process has been taken away, or its condition is over, it happens unheard, and what it took from a container is gone (8.8). An item waits at the ticket (section 2). `sim.leave` is `sim.cancel` for it. An item in a condition is collected with `sim.collect_item(ticket)`; if the process is told of the condition and does not, it is dropped.

**An item is `{ key: f64, handle: u64 }`.** `Sim` cannot be generic, because the `Process` trait that names it cannot (OPEN-11), so an item cannot be of a type of the model's. `handle` is an index into whatever table the model keeps; a wake carries the item as a small value. `key` is what a filter selects by and what a priority store orders by, which is SimPy's `PriorityItem(priority, item)`.

**A filter is a value**: `Any`, `KeyIs`, `KeyBetween`, `HandleIs`. A stored predicate is impossible, because Blood stores only functions that capture nothing. SimPy models mostly filter by a kind, a size or an identity, and these cover that. The gap to SimPy: a predicate over several attributes at once, and one whose answer changes with time (9.11), have no counterpart. A model folds the attributes into the key, or keeps a store for each kind.

**Capacities.** A store's is a `u64`, with `std.u64.MAX` for SimPy's infinite default. A container's is an `f64` and can be infinite.

**Ids.** A `ResourceId`, `ContainerId` or `StoreId` that the model does not have is a model error (`UnknownResource` and so on), in every call that takes one. The index in an id is private, so an id of one kind cannot be made into one of another by hand. A model that keeps the numbers of its resources in a table, for example in a series, uses `r.number()` and `sim.resource_at(number)`, which checks the number.

An id of *another model* is still accepted if this model has an object with that number. The operation then goes to the wrong object, without a word. To find it, each id would carry a number of its model. Tried on `examples/queue` with 10^6 customers, that costs 1.1% more instructions and 7% more memory, because process states hold ids. The price is not the obstacle. A model has no way to get a number that no other model has: Blood has no global counter, so `Model.new` would have to take the number as an argument, and two models with the same one would be as before. A program with several models at once, the only one that can make the mistake, is better served by a type of its own around each model's ids. The same holds for tickets and units.

## 5. What each type has to do

All of them are built, as described here: `PriorityResource` and `PreemptiveResource` in `priority.blood`, `Container` in `container.blood`, `Store`, `FilterStore` and `PriorityStore` in `store.blood`. What follows is the specification they were built to.

For all three: write the tests first, one for each rule, from the cases in `differential/simpy_cases` whose names begin with the number of the section. Three rules have no test, because nothing here corresponds to them: 6.6 (a process that waits for its own release), 9.10 (removal by equality) and 9.11 (a filter whose answer changes). Show that each test can fail. Add the operations to `differential/` on both sides, with a new kind number for each, in `Gen.pause` or in a kind of round of their own, and list the planted faults in section 4.8 of the specification. Asks belong in `either` and `pair` conditions too, and must meet interrupts with all four causes. Update the table in section 3.5 of the specification.

### `priority.blood`: PriorityResource and PreemptiveResource

Source: `resources/resource.py`. Rules: sections 6 and 7. Cases: `06_priority_*`, `07_preempt_*`.

| Function | What it has to do |
| --- | --- |
| `Sim.add_priority_resource`, `Sim.add_preemptive_resource` | A `Resource` with a `ranked` entry. `BadCapacity` for 0. |
| `Sim.request_with(r, pid, priority, preempt)` | `may_wait`; `NoPriorities` for a resource whose `ranked` is NOTHING; `new_ask(.Unit)`; count it in `Resource.waiting`; insert its `Rank` into `line` behind all whose key is not greater, the key being (priority, time of the request, not preempt) (6.1, 6.2); `scan_ranked`. |
| `scan_ranked(index)` | Try the head only (7.12). A free unit goes to it. Without one, if the resource is preemptive and the head wants to preempt, the user with the greatest key loses its unit if that key is strictly greater (7.1, 7.2), the first granted among equals (7.3). Then, in this order: strike the victim off `users`, `preempt_user`, add the winner to `users`, `serve` it (7.6). `in_use` does not change in a preemption. At most one grant for each scan (6.5). |
| `strike_user(index, serial)` | Take the ask off `users`; `false` if it is not there (7.8). |

`request`, `release`, `leave`, `cancel`, `collect` and the event of a release call these already. `Rank.time` is `sim.now()` at the request. If the victim's grant has not been processed (7.10), its ask is still `Granted` and becomes `Struck`: the event then tells the process only if it went back to the request, and leaving still makes a release event (7.8), which can cause a late preemption (7.13). If the ask is `Parked` in a condition, it becomes `Spent`: `collect_for` hands over a unit that is no longer good, as SimPy leaves such a request in the result. When the victim has ended or is running, `preempt_user` records the model error (7.14); the run ends with it, so the damaged state that SimPy leaves behind cannot be seen.

Differential operations: request with a priority of 0 to 2, with and without `preempt`, on a preemptive and on a plain priority resource; a `Preempted` wake logs `by` and `since`, and the victim releases its unit then or goes on with it and releases it later.

### `container.blood`: Container

Source: `resources/container.py`, `resources/base.py` 204-280. Rules: section 8. Cases: `08_container_*`.

| Function | What it has to do |
| --- | --- |
| `Sim.add_container(capacity, level)` | `BadContainer` unless `capacity > 0` and `0 <= level <= capacity` (8.11). |
| `Sim.fill(c, amount, pid)`, `Sim.draw(c, amount, pid)` | `may_wait`; `BadAmount` unless `amount > 0` and finite, which also refuses NaN (SimPy accepts NaN and infinity, see section 6); `new_ask(.Fill)` or `(.Draw)`; append to the own queue and scan that queue only (8.2, 8.6). |
| a scan, one for each queue | From the head, serve while it can be served: a fill if `capacity - level >= amount`, in that form (8.9), a draw if `level >= amount`. Change the level by one addition or subtraction for each (8.1, 8.5). Stop at the first that cannot be served (8.4). |
| `after_container_ask(ask)` | Scan the other queue: draws after a fill, fills after a draw (8.2). |

Differential operations: fill and draw of 1 to 4 on a container of 5, and both against a time limit with `cancel`. Amounts such as 0.1 belong in a unit test, where rule 8.9 shows.

### `store.blood`: Store, FilterStore, PriorityStore

Source: `resources/store.py`, `resources/base.py` 204-280. Rules: section 9. Cases: `09_store_*`, `09_filterstore_*`, `09_prioritystore_*`.

| Function | What it has to do |
| --- | --- |
| `new_store(kind, capacity)` | `BadCapacity` for 0 (9.15). |
| `Sim.put(s, item, pid)` | `may_wait`; `new_ask(.Store)`; append to `puts` and scan `puts`: if there is room, the head's item goes in and the head is served, one for each scan (9.2, 9.4). |
| `Sim.get_where(s, filter, pid)` | `may_wait`; `new_ask(.Get)`; append to `gets` and scan `gets`. A filter other than `Any` on a store that is not a filter store is the model error `NoFilters`; SimPy has no such call. |
| a scan of `gets` | Plain and priority store: the head only, one item for each scan (9.1, 9.2, 9.12). Filter store: all gets from the oldest to the newest, each with the oldest item that fits; one without an item keeps its place and blocks nobody (9.7 to 9.9). `put_goods(slot, item)` before `serve(slot)`. A get that waits is tried only on the items that came in since the last scan, because it has refused all the others and a filter is a value. So n gets that find nothing cost n tries and not n^2. Finding one item is still linear in the items, and a put is still shown to every get that waits. |
| `after_store_ask(ask)` | Scan `gets` after a put, `puts` after a get (9.2, 9.3). |

The priority store keeps its items in `sorted`, a `PyHeap` with the key as priority and the handle as item. It moves its entries exactly as `heapq` does, so equal keys leave in SimPy's order, which is not that of arrival (9.13); do not use another heap. Rule 9.10, removal by equality, matters only if two items are equal in key and handle, and then nobody can tell them apart.

Differential operations: put and get on all three kinds with a capacity of 2 and of 8 (with 2 alone, no fault in the order of equal keys showed), keys of 0 to 3 so that ties happen, and all four filters. The log of a get has the key and the handle.

## 6. Gaps

Constructs of SimPy that simpulse does not have:

- **Events that fail** (3.7 to 3.11, 4.4 to 4.6, 5.12, 5.13) and processes that raise. A Blood function type cannot carry a failure into a process, and `step` declares none. A model fires a signal, or ends a process, with a value that means failure.
- **Waiting for one's own release** (6.6), as in `yield res.release(req)`. `sim.release` returns nothing, so there is no ticket for the release event. A hold of 0 right after the release resumes the process after that event, but as one event more.
- **`run(until=event)`** (10.1 to 10.6) as SimPy has it. `Model.run_until_ended` and `Model.run_until_fired`, added on 1 January 2027, stop when the process has ended or the signal has been fired and every process that waits for that directly has been woken. SimPy returns in the middle of that (10.1) and puts the event back with priority -1 (10.2), so between the two calls some waiters have been resumed and others have not; the run as a whole is the same in both. A run whose event never comes ends when nothing is left, without an error (10.6), and one whose event was over before the call executes nothing (10.4).
- `cause` and the values of signals and ends are numbers, not objects. A model that needs more passes an index into a table of its own.

Places where a model that has the same calls can still behave differently:

- The grant of a request that nobody waits for wakes the process (section 2, rule 2.4). That is a request that an interrupt took the process away from, or one that lost an `any_of` of which the process has been told. SimPy lets it happen unheard.
- What has been collected is lost when the process has been told of it and does nothing in that step. In SimPy it lives as long as the event object.
- An item of a get that was cancelled too late, and that nobody hears of, is dropped. In SimPy the event still has it.
- A request, a hold or a wait for a signal that was cancelled counts as over when a condition is made of it afterwards (5.6). In SimPy a cancelled request never happens, and the other two cannot be cancelled.
- A process that `sim.end` ends from outside before its start makes its end event at once, not when its start would have come.
- A ticket of another model is noticed (`UnknownTicket`) only if this one has no record at its place. Otherwise it counts as a ticket of something that is over, or is mistaken for one with the same serial number.

Where SimPy loses a *unit of a resource* without a word, simpulse reports it. These behaviours are listed in `docs/simpy-suspected-bugs.md`:

- 1.7, releasing a request that is still queued: impossible, since there is no `Unit` to release before the grant.
- 1.9, a grant that arrives while patience runs out: `leave` gives the unit back, and after a `cancel` that came too late the `Granted` wake brings it.
- 2.4, the request of an interrupted process: the grant wakes the process, and `UncollectedGrant` ends the run if it ignores the unit. The same holds for a request that lost an `any_of`.

Items and amounts are different. An amount that was taken for a process which does not hear of it is lost without a word, as in SimPy (8.8). An item waits at its ticket, and is lost without a word in the four cases of section 2: the process has been told of the get or of its condition and does not collect the item in that step; it had cancelled the get, too late; it cancels the condition; or it ends (9.6). Items and amounts are plain numbers and not linear values, and no error and no counter reports the loss.

A request that a process lost to a preemption before it heard of the grant can still be given up with `leave`, however late, and that makes a release event, as leaving the `with` block does in SimPy. The kernel used to remember only the latest 8 such requests of a process. It now remembers all of them, at one bit or less for each (section 7), so this difference from SimPy is gone (`differential/review_cases/types/late_leave.py`).

Three rules exist so that records can be used again, and none has a counterpart in SimPy:

- A condition that can no longer be met, because it is over, was given up or has died, does not listen for the process. `rejoin` used to accept such a ticket although nothing could come of it.
- A wait for a signal that nobody hears of any more cannot be given up while that signal is told: `cancel` returns `false`. It used to return `true`, although nothing was left to give up.
- `rejoin` of a condition inside one that is over makes the process wait for it, even if the process already waits for a condition around both. It used to return `true` and leave it at that, and `Report.unfinished` did not count the process if that was all it waited for in the end. In SimPy a process never waits for two things at once.

simpulse refuses two amounts that SimPy accepts for a container. A put or get of NaN waits for ever in SimPy. An infinite amount can wait for ever too, or, in a container without a limit, be served: after `put(inf)` and `get(inf)` the level is NaN, every comparison with it is false, and the container serves nobody again, without a word. Both are the model error `BadAmount`. An infinite *level*, from the start or by adding up, is allowed. It behaves as in SimPy: every draw is served, and no fill, because the room is `inf - inf`.

Beyond SimPy: waiting for several things without a condition, and cancelling a hold, a wait for a signal or for an end, or a condition. No condition hears of a wait that was cancelled, and a condition that was cancelled before it was decided kills none of those inside it. A process that gives up `inner | limit` with `sim.cancel` and goes on with `inner` is therefore resumed, where SimPy, which cannot give the outer condition up, lets it wait for ever once `limit` has happened. Without the `cancel` both do that (`differential/review_cases/07_outer_given_up.py`).

## 7. Records that are used again

A run may be long, so the memory it takes must depend on what is alive and not on what there has been. SimPy leaves that to reference counting. Here a model holds numbers, and the kernel cannot see which of them it has forgotten. So a record is used again as soon as the *kernel* has no use for it, and what a model could still ask about it is kept in a much smaller form.

**When.** A record that is over in the ordinary way goes to the free list of its table at once. The others are found by a search, `sweep_asks`, `sweep_waits`, `sweep_signals` or `sweep_lives`. It runs only when a table is full and would have to grow, and next when there are about twice as many records as it left. So a search costs a fixed amount for each record made, the tables are never much longer than about twice the most that was needed at once, and a model whose tables do not grow never pays for it.

**What a search takes:**

| Record | It is of no use when | What stays |
| --- | --- | --- |
| Hold | it has happened or was cancelled. Cancelled ones leave the heap when they outnumber the others | nothing |
| Ask (request, put, get, fill, draw) | it was cancelled, though it is still in a queue, or a preemption has taken its unit | for a lost request, whether `leave` still has an effect: one bit |
| Wait for a signal or for an end | neither its process nor a living condition can hear of it | that it was not over: one bit |
| Condition | it has no members left and so can never be met | that it was not over, and whether its process waits for it: two bits |
| Signal | it is over, with all the others in its page | its value |
| Process and its end | it has ended, its end has been told, and nothing is kept for it, with all the others in its page | its value, and its state for `close` |

**What a search leaves alone.** An event made by `post` names its record by index alone. The states that such an event stands for (`Granted`, `Struck`, `Fired`, `Due`, an end that is not over) are not among those that a search takes. The signal or the end that is being told is named in `Sim.telling`, and its page stays. An ask in the queue of a resource leaves the queue before its record is used again.

**Tickets.** Every wait has a serial number, and no two have the same. A ticket carries it, so a ticket whose number is not in the record that it names is of a wait that is gone. What it can do then:

| Ticket or number whose record has a new owner | Answer |
| --- | --- |
| a hold, an ask or a condition that is over | as before: `happened` is `true`, `cancel`, `leave` and `rejoin` are `false`, `collect_for` and `collect_item` have nothing |
| a request lost to a preemption | `leave` returns `true` once and makes the release event; `collect_for` has the useless unit once |
| a wait that was not over | `happened` is `false`. `rejoin`, or a new condition with the ticket, makes a new record for it, at the end of the line as always; `Gone.moved` then says where that is. `cancel` works once |
| a ticket of another process | the model error `NotYourTicket`: the owner is in the ticket |
| a ticket with a place that no table has | the model error `UnknownTicket` |
| a signal | `signal_value` has its value, `fire` is `FiredTwice`, a wait for it goes on at once |
| a process | `has_ended`, `end_value` and `await_end` as before; to interrupt it or to make it wait is `EndedProcess` |

The bits are in `marks.blood`, by serial number. A stretch of 4,096 numbers in which all that matter have the same bit takes 4 bytes.

**Numbers.** Signals and processes have numbers that a model sees, in traces and reports too, so these are never given out twice. Their records are kept in pages of 256 (`pages.blood`), and when all of a page is over, its place goes to the next page. `Pages.starts` says where the records of a number are. Until the first page goes it is empty and the number is the place, so a model that never gets there pays for one comparison. After that every access to the record of a signal or a process takes one more look. One signal or process that lives on keeps its page of 256.

**What still grows,** in bytes, for a run without end:

- 8 for each page of 256 signals or processes, and 8 for the value of each if they are not all equal in the page.
- At most two bits for each condition and one for each other wait, where some of those with neighbouring numbers were over and some were not.
- The last state of each process that has ended, because `Model.finish` hands it to `Process.close`, in the order of the pids. A process type whose `close` does nothing but consume the state can say so with `fn closes_quietly() -> bool { true }`. The kernel then closes these states during the run, at a time that is not specified, and they do not pile up. The default is `false`.
- What came for a process while it was away from a condition and that it never fetches (section 2), all the more if it is interrupted for ever.
- A process that stops without `sim.end`. For the kernel it is alive.
- The trace and the observations, if the model has them.

**How it is tested.** `reuse_tests.blood` has a test for each row above and for each way in which a record could be taken too early; `differential/growth_tests.blood` measures the loops. `rough_tests.blood` runs random scripts with a search before every action and without any, and the logs must be equal. `differential/churn.sh` compares long models that have few things alive with SimPy, with pages of 256 and of 2. `differential/trees.sh` compares models about conditions inside conditions, half of them with calls of `sim.cancel` that SimPy does not have; there `trees.py` takes the wait out of SimPy's callback lists by hand.
