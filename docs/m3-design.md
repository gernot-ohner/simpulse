# M3 design: waits, interrupts, signals, conditions, and the types built on them

30 December 2026. Base: M2 (`m3-parity`, d03c5b9). Compared with SimPy 4.1.2; line numbers are those of the installed source (`events.py`, `core.py`, `resources/*.py`).

Letters in brackets, as in (f), name a check in `spike/simpy/waits.py`, which runs SimPy and asserts the behaviour. "Read" marks a rule taken from SimPy's source and not run on its own.

## 1. The idea

In SimPy a process waits for exactly one event, its target. Events exist independently of who waits for them: a process that stops waiting is taken off the event's callback list, and the event happens anyway.

In simpulse a process asks for things in a step and is woken for each. M3 keeps that and gives every request for a wake a name, the **ticket**. A ticket names an event; a **link** says who hears of it: the process itself, a condition the ticket is part of, or nobody. All of M3 is operations on links.

```
pub struct Ticket { .. }                      // Copy, Eq
pub fn Sim.hold(mut sim, pid: u64, delay: f64) -> Ticket
pub fn Sim.request(mut sim, r: ResourceId, pid: u64) -> Ticket
pub fn Sim.cancel(mut sim, t: Ticket) -> bool      // give the wait up; false if it was over
pub fn Sim.rejoin(mut sim, t: Ticket) -> bool      // wait for it again; false if it is over
pub fn Sim.happened(sim, t: Ticket) -> bool        // SimPy's `processed`
pub fn Sim.collect_for(mut sim, t: Ticket) -> Option<Unit>
```

**How a link is stored.** Every process has an epoch. A wait of the process itself stores the epoch at which it was made; the wait counts only while the process still has that epoch. An interrupt, or the end of the process, raises the epoch, which detaches all its waits in one step without a list of them. A member of a condition stores the condition instead. The link of a hold is kept beside the calendar slot of its event; other waits have a record of their own.

## 2. Mapping

| SimPy | simpulse | Wake | Checked |
| --- | --- | --- | --- |
| `yield env.timeout(d)` | `sim.hold(pid, d)` | `Held { ticket }` | M2 |
| `yield res.request()` | `sim.request(r, pid)` | `Granted { resource, ticket }` | M2 |
| leaving `with res.request()` | `sim.cancel(t)` or `sim.release(move unit)` | | (a), (b) |
| `p.interrupt(cause)` | `sim.interrupt(p, cause)` | `Interrupted { cause, by }` | (d), (e) |
| `yield` the same event again | `sim.rejoin(t)` | as before | (c), (d) |
| `env.event()`, `e.succeed(v)`, `yield e` | `sim.add_signal()`, `sim.fire(s, v)`, `sim.wait(s, pid)` | `Signalled { signal, value, ticket }` | (f), (g) |
| `return v`, `yield p` | `sim.end(pid, v)`, `sim.await_end(p, pid)` | `Ended { process, value, ticket }` | (i) |
| `a \| b`, `a & b` | `sim.any_of(pid, [a, b])`, `sim.all_of(pid, [a, b])` | `Met { ticket }` | (h) |

### Cancelling

`sim.cancel(hold)` removes the event. It keeps the sequence number it took when it was made, so the order of all other events is untouched, as in SimPy. One thing differs, deliberately: in SimPy an abandoned timeout still happens and moves the clock (d), so `env.now` after a run that drains may be the time of a timer nobody waited for. A cancelled hold never moves the clock. A hold that is merely detached, by an interrupt or because its condition is over, does happen, as in SimPy.

`sim.cancel(request)` does what leaving SimPy's `with` block does (`resource.py` 85-96: `cancel()`, then `release()`), not what `cancel()` alone does:

- Still queued: the process leaves the queue, and a release event is made that serves the queue once. The extra event is visible: a unit given back later in the same instant reaches the next in line earlier (a).
- Granted, but the grant not delivered: the unit goes back by a release event and the process is not woken. `cancel()` alone does nothing here (`base.py` 80) and the unit is lost unless the program also releases it (b).
- Delivered or cancelled before: nothing, and `cancel` returns `false`.

A ticket carries its owner. Cancelling, rejoining or collecting on another process's ticket is the model error `NotYourTicket`. A ticket whose wait is over is not an error, since a process with two waits cannot always know which is over; the call returns `false`.

### Who names the process (OPEN-13)

The parameter stays, and it is checked: inside a step, a pid other than that of the running process is the model error `ActsForOther`. SimPy has no way to make another process wait, and no model in the repository does it. Every M2 call keeps compiling, and the silent mistake that OPEN-13 describes is gone. `fire`, `interrupt`, `cancel` and `release` take no pid of the caller; the kernel knows it.

### Interrupts

`sim.interrupt(target, cause: f64)` makes an urgent event at the current time (`events.py` 282-298). When it is processed the target is detached from what it waits for and woken with `Interrupted { cause, by }`; `by` is `.None` for an interrupt from outside a step. Several interrupts arrive in the order they were made, and one that finds its target ended is dropped (e). Interrupting an ended process or oneself is an error in SimPy (e) and here: `EndedProcess`, `SelfInterrupt`.

What becomes of the target's waits:

- Holds, signals, ends of processes and conditions are **detached**, as in SimPy. They happen later and wake nobody. `sim.rejoin(t)` is SimPy's second `yield t`: if the event is over it returns `false`, and the process goes on in the same step, as SimPy does (d). `sim.cancel(t)` removes it.
- A **request stays in the queue and stays the process's own**. In SimPy it also stays queued; a process that neither leaves the `with` block nor yields the request again is granted a unit that nobody gives back (c). Here the grant still arrives as `Granted`. So a model cancels the request (SimPy's `with`) or simply goes on waiting (SimPy's second `yield req`), and one that forgets gets `UncollectedGrant` where SimPy leaks. A unit is linear, so a grant without a receiver must not pass in silence. The one visible difference: a process that waits for something else in between hears of the grant then, not when it yields the request again.

A held unit is in the process's state, so the compiler makes the arm that handles the interrupt say what happens to it.

### Signals

`Event.succeed` makes one normal event, and all waiters are resumed while it is processed, in the order they began to wait; nothing comes between them, not even an urgent event the first one causes (f). So `fire` makes one event and the kernel steps all waiters from it, where the task description expected an event for each. A process that rejoins goes to the end of the line (read: 435, `callbacks.append`).

A process that waits for an event that is over continues at once and without an event (`events.py` 429-436; (d), (g)). `sim.wait` on such a signal therefore steps the process again as soon as its step returns. "Over" means that the event has been processed: a signal fired in this instant and not yet processed still wakes its waiters by its event.

Firing twice is the model error `FiredTwice` (`events.py` 178). `Event.fail` has no counterpart; a model passes a value that means failure.

### The end of a process

A SimPy process is an event that happens when its generator returns. A state machine does not return, so it says `sim.end(pid, value)` in its last step. The end is a normal event made after that step, as in SimPy (`events.py` 411-417). An ended process is never woken again: its waits are detached, a request it left behind is an `UncollectedGrant` when granted, and asking for a wait is `EndedProcess`. Its last state stays until `Model.finish` closes it. A process that never calls `end` is alive for `await_end` and for `interrupt`; M2 models need no change.

### Conditions

`any_of` and `all_of` take tickets and return a ticket. The members now report to the condition and no longer wake the process. When the condition is met it makes a normal event of its own (`events.py` 591-606), so the process is woken one event later than the member, and whatever happens in between counts too (h). On `Met` the process asks `sim.happened(t)` for each member, which is SimPy's `t in result`. Nothing is cancelled. A member that has happened already counts at once; an empty list is met at once (530-533). Conditions nest.

A request that is granted inside a condition keeps its unit on the ticket until `sim.collect_for(t)`. After a step, a unit on a ticket that belongs to no condition the process still waits for is an `UncollectedGrant`. A request that lost an `any_of` is again the process's own, as after an interrupt: cancel it or be woken by it. Reneging is then

```
.Asking { .. } => { let ask = sim.request(r, pid); let limit = sim.hold(pid, patience)
                    sim.any_of(pid, [ask, limit]); State.Waiting { ask, limit } }
.Waiting { ask, limit } => match sim.collect_for(ask) {
    .Some(unit) => { sim.cancel(limit); .. }
    .None => { sim.cancel(ask); .. } }
```

Without `any_of`, a process may hold both tickets itself and cancel the other when one wake comes. That is one event faster than SimPy's `req | timeout` and orders simultaneous events differently. The differential test has both forms; for the direct one the SimPy side uses a small event class that resumes the process from the first callback.

A ticket has one link, so it can be in one live condition at a time (`TicketInUse` otherwise). SimPy allows `(a & b) | (a & c)`; here a model waits for the signal `a` twice, and for a hold or request there is no counterpart.

## 3. What the traces show

The trace has one line for each wake: kinds 1 start, 2 held, 3 granted, 4 interrupted, 5 signalled, 6 ended, 7 met. `detail` is the signal, the ended process, or for an interrupt the pid of the sender plus one (0: from outside). Events that wake nobody are not written, as for releases in M2. The differential log gets an entry for every wake of a process and for every action, so that the order of all steps is compared and not only that of grants. New operations: `race` (request and hold, first wake cancels the other), `interrupt`, `fire`, `wait`, `await end`, `any`, `all`. An interrupted process abandons its wait or goes back to it, depending on the cause.

## 4. The later types

**One record for everything a process can be granted.** Requests, container and store operations share the table of asks: serial, owner, link, state (queued, granted, parked on the ticket, withdrawn) and which object they belong to. Tickets, cancelling, rejoining, conditions and the collection rule then work for all of them. What only one type needs (amount, item, priority) lives in the queue of that type, in its own file. The shared files call these functions, which are stubs that record `NotBuilt` until the type exists.

**PriorityResource and PreemptiveResource (`priority.blood`).** Both are a `Resource` with a discipline, as in SimPy, where they are subclasses; `ResourceId`, `Unit`, `release`, `cancel` and `Granted` stay the same. `sim.request_with(r, pid, priority: i64, preempt: bool)` queues by (priority, time, not preempt), then arrival (`resource.py` 135, 165). A preemptive request that finds no free unit compares itself with the user whose key is greatest (278-290). If it wins, the user is struck off the list of users at once and gets an urgent `Preempted { resource, by, since }`, delivered by the machinery of interrupts. The user still has a linear `Unit` in its state and must hand it to `release`. A `Unit` carries the serial of its ask; `release` finds that serial is no longer a user, so it frees nothing and only makes the release event, which is exactly what leaving `with` does in SimPy after a preemption (219-224).

**Container (`container.blood`).** Two queues with amounts. A put or get that can be served is served in the call; its event first serves the opposite queue and then wakes its process (`base.py` 53-55, 104-106: the trigger is the first callback). Unlike `Resource`, a trigger goes on serving until one request cannot be met (`container.py`, `_do_put` returns `True`). Cancelling a queued operation makes no event, and one already served is not undone (`base.py` 80, 131).

**Store, FilterStore, PriorityStore (`store.blood`).** `Sim` cannot be generic without a generic `Process` trait (OPEN-11), so an item is a small value, not a type of the model's:

```
pub struct Item { pub key: f64, pub handle: u64 }
pub enum Filter { Any, KeyIs { key: f64 }, KeyBetween { low: f64, high: f64 }, HandleIs { handle: u64 } }
```

`handle` is an index into whatever table the model keeps. `key` is what a filter selects by and what a priority store orders by, which is SimPy's `PriorityItem(priority, item)`. A stored predicate is impossible, because Blood stores only functions that capture nothing. SimPy models filter mostly by a kind, a size or an identity, and these filters cover those cases. The gap: a predicate over several attributes, or one whose answer changes with time, has no counterpart; a model folds the attributes into the key or keeps a store for each kind. A get is served in the call and the item travels in the wake `Got { .. }`, so no linear value is involved.

Per type, what the agent who builds it owes:

| | Priority, preemptive | Container | Stores |
| --- | --- | --- | --- |
| File | `priority.blood` | `container.blood` | `store.blood` |
| SimPy | `resource.py` 111-165, 227-291 | `container.py`, `base.py` 204-280 | `store.py`, `base.py` 204-280, Python's `heapq` |
| Differential ops | request with priority, with and without preempt, on interrupted users | put, get, cancel while queued | put, get, get by filter, on all three stores |

Section 5 lists the functions, once the skeleton exists.

Two traps for those agents. `PriorityStore` keeps its items with `heappush` and `heappop`, which are not stable, so items with equal keys come out in an order that only a port of `heapq` reproduces. And `FilterStore._do_get` returns `True`: a get that cannot be served does not block the ones behind it.

## 5. Functions the skeleton leaves to be written

To be filled in at Stage 4.

## 6. Verified and only read

Run in SimPy: everything with a letter above. Read only: a rejoining process goes to the end of the line; conditions with an empty list; everything in section 4. Read rules that a stage builds on are checked by its differential test, and this list shrinks accordingly.
