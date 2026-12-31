# M3 design: waits, interrupts, signals, conditions, and the types built on them

30 December 2026. Base: M2. Compared with SimPy 4.1.2.

Numbers in brackets, as in (1.5), are the rules of `docs/simpy-semantics.md`, each of which has source lines and a case that runs in SimPy. The policy for M3 is to match SimPy event for event, accidental behaviour included, wherever simpulse has the construct. Where it has none, section 6 says so.

## 1. The idea

In SimPy a process waits for exactly one event, its target. Events exist independently of who waits for them: a process that stops waiting is taken off the event's callback list, and the event happens anyway.

In simpulse a process asks for things in a step and is woken for each. M3 keeps that and gives every request for a wake a name, the **ticket**. A ticket names an event; a **link** says who hears of it: the process itself, a condition the ticket is part of, or nobody. All of M3 is operations on links.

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

A SimPy process is an event that happens when its generator returns. A state machine says `sim.end(pid, value)` in its last step instead. The process counts as ended from then on (2.10), and its end is a normal event that the kernel makes after that step, whether or not anybody waits (4.1, 4.3). An ended process is never woken again; a request it left behind is an `UncollectedGrant` when it is granted, and asking for a wait is `EndedProcess`. Its last state stays until `Model.finish` closes it. A process that never calls `end` is alive for `await_end` and `interrupt`; M2 models need no change.

### Conditions

`any_of` and `all_of` take tickets and return a ticket. The members then report to the condition and no longer wake the process. When the condition is decided it makes a normal event of its own, so the process is woken one event later than the member that decided it, and what happens in between counts (5.1, 5.3). On `Met` the process asks `sim.happened(t)` about each member; that is SimPy's `t in result`, and false for a request that is granted but not processed (5.4). Nothing is cancelled (5.8). Members that are over already count at once, and the condition still costs its event (5.6). simpulse cannot tell a wait that has happened from one that was given up, so a request that was cancelled in the queue counts too, where in SimPy it never happens; one without members is met at once (5.7). A ticket given twice is met by one event, as in SimPy (5.5).

Conditions nest, at one event for each level (5.9). When an outer condition is processed, the inner ones that have not fired never will, even if somebody waits for them (5.11); the kernel finds this out when a member of the inner condition happens, by looking at the conditions above it. A condition that died this way keeps its record of 72 bytes, so that `happened` never says it was met. An interrupt detaches the process and leaves the condition alone (5.14); the process may go back to it with `rejoin`, or use its members for another condition, but not both (`TicketInUse`).

A request that is granted inside a condition keeps its unit on the ticket until `sim.collect_for(t)`. After every step, a unit on a ticket of the process that is in no condition the process still waits for is an `UncollectedGrant`. A request that lost an `any_of` is again the process's own, as after an interrupt: leave it or be woken by it. Reneging is then

```
.Asking { .. } => { let ask = sim.request(r, pid); let limit = sim.hold(pid, patience)
                    sim.any_of(pid, [ask, limit]); State.Waiting { ask, limit } }
.Waiting { ask, limit } => match sim.collect_for(ask) {
    .Some(unit) => { sim.cancel(limit); .. }
    .None => { sim.leave(ask); .. } }
```

Without `any_of`, a process may keep both tickets itself and give the other up when one wake comes. That is one event faster than SimPy's `req | timeout` and orders simultaneous events differently. The differential test has both forms; for the direct one the SimPy side uses a small event class that resumes the process from the first callback.

## 3. What the traces show

The trace has one line for each wake: kinds 1 start, 2 held, 3 granted, 4 interrupted, 5 signalled, 6 ended, 7 met. `detail` is the signal, the ended process, or for an interrupt the pid of the sender plus one (0: from outside). Events that wake nobody are not written, as for releases in M2. The differential log gets an entry for every wake of a process and for every action, so that the order of all steps is compared and not only that of grants. New operations: `race` (request and hold, first wake cancels the other), `interrupt`, `fire`, `wait`, `await end`, `either` (`request | timeout`), `both` (`signal & timeout`, or that `| timeout`), `pair` (two requests at once). An interrupted process gives its wait up, in either way, or goes back to it, depending on the cause.

## 4. The later types

**One record for everything a process can be granted.** Requests, container and store operations share the table of asks: serial, owner, link, state (queued, granted, parked on the ticket, withdrawn) and which object they belong to. Tickets, cancelling, rejoining, conditions and the collection rule then work for all of them. What only one type needs (amount, item, priority) lives in the queue of that type, in its own file. The shared files call these functions, which are stubs that record `NotBuilt` until the type exists.

**PriorityResource and PreemptiveResource (`priority.blood`).** Both are a `Resource` with a discipline, as in SimPy, where they are subclasses; `ResourceId`, `Unit`, `release`, `cancel`, `leave` and `Granted` stay the same. `sim.request_with(r, pid, priority: i64, preempt: bool)` queues by (priority, time, not preempt), then arrival (`resource.py` 135, 165). A preemptive request that finds no free unit compares itself with the user whose key is greatest (278-290). If it wins, the user is struck off the list of users at once and gets an urgent `Preempted { resource, by, since }`, delivered by the machinery of interrupts. The user still has a linear `Unit` in its state and must hand it to `release`. A `Unit` carries the serial of its ask; `release` finds that serial is no longer a user, so it frees nothing and only makes the release event, which is what leaving `with` does in SimPy after a preemption (7.8, 1.6).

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

## 5. Functions the skeleton leaves to be written

To be filled in at Stage 4.

## 6. Gaps

Constructs of SimPy that simpulse does not have:

- **Events that fail** (3.7 to 3.11, 4.4 to 4.6, 5.12, 5.13) and processes that raise. A Blood function type cannot carry a failure into a process, and `step` declares none. A model fires a signal, or ends a process, with a value that means failure.
- **One ticket in two conditions that the process waits for**, as in `(a & b) | (a & c)`. A ticket reports to one place. For a signal or the end of a process the model waits twice, which gives two tickets; for a hold or a request it is the model error `TicketInUse`.
- **`run(until=event)`** (10.1 to 10.6). `Model.run_until` takes a time only.
- `cause` and the values of signals and ends are numbers, not objects. A model that needs more passes an index into a table of its own.

Where SimPy loses something without a word, simpulse reports it. These behaviours are listed in `docs/simpy-suspected-bugs.md`:

- 1.7, releasing a request that is still queued: impossible, since there is no `Unit` to release before the grant.
- 1.9, a grant that arrives while patience runs out: `leave` gives the unit back, and after a `cancel` that came too late the `Granted` wake brings it.
- 2.4, the request of an interrupted process: the grant wakes the process, and `UncollectedGrant` ends the run if it ignores the unit. The same holds for a request that lost an `any_of`.

Beyond SimPy: cancelling a hold, and waiting for several things without a condition.
