# Discrete-event simulation library for Blood: specification

Draft 0.4, 30 December 2026. Package name: `simpulse`.

Blood is at 0.0.30 and pre-alpha. Statements about Blood marked "verified" were checked on 30 December 2026 by compiling and running code against the 0.0.28 compiler, in small experiments or in the library itself. The repository moved to 0.0.29 on 31 December 2026 and to 0.0.30 on 1 January 2027, and the tests and the spike were run again on each; statements marked "documented" were read in Blood's own guide and not exercised. Identifiers of the library belong to code in the repository where the text says so, and are proposals everywhere else. The feasibility spike (milestone M0) settled the questions that earlier drafts marked OPEN; section 6 lists the answers, and two new questions that came up while building M2.

Draft 0.2 differs from draft 0.1 in one large way. Draft 0.1 assumed that a process could be a Blood task running in virtual time. The spike showed that this works only inside Blood's test VM (OPEN-1 in section 6), so a process is now an explicit state machine (section 3.3).

Draft 0.3 records the answers to the last five open questions. Time is generic with doubles and integer ticks (3.1), random streams and the trace sink are fields of the simulation state (3.4), the process trait gained `close` and a simpler `step` (3.5), and the differential tests read committed SimPy traces (4.4).

Draft 0.4 describes the process layer and `Resource` as built in milestone M2. The process layer runs on doubles only (3.1). A resource grant is always an event, model errors come out when the model is finished, and lists of inputs live in the simulation state (3.5). The library's speed is measured beside the prototype's (3.3), the queue oracles, relations and seeded faults are built (4.2, 4.3, 4.8), and OPEN-11 and OPEN-12 are new (6).

## 1. Purpose

The library provides process-interaction discrete-event simulation in Blood, with feature parity against the core of SimPy 4.1. Its distinguishing property is meant to be evidence of correctness: every kernel and resource behaviour is checked against an independent oracle, and the checks ship with the library.

Parity means the same constructs, the same event order and the same traces. It does not mean the same coding style. A SimPy process is a generator that pauses in the middle of a function. Blood 0.0.28 has nothing equivalent in compiled code, so a process here is written as a state machine.

Out of scope for the first release are animation and graphical model building, continuous and hybrid simulation, agent-based modelling, parallel and distributed simulation of a single replication, and simulation optimization. Also out of scope is process code written as one straight-line function that pauses at each hold; section 3.3 says why and what would bring it back. Independent replications run in parallel from the start, since that needs no synchronization.

## 2. Ground truth

There is more ground truth available here than for most software, and it comes in three strengths.

| Oracle | What it checks | Strength |
| --- | --- | --- |
| SimPy 4.1.x, run on the same scenario with the same variate tape | Event ordering, resources, stores, containers, interrupts, condition events | Exact, timestamp for timestamp |
| Lindley recursion, W(n+1) = max(0, W(n) + S(n) - A(n+1)) | Waiting times in a G/G/1 FIFO queue for arbitrary input sequences | Exact |
| Kiefer-Wolfowitz workload recursion | Waiting times in a G/G/c FCFS queue for arbitrary input sequences | Exact |
| A naive reference kernel in the test tree (sorted list, no optimizations) | The production future event list, including cancellation | Exact |
| Finite-horizon identities: flow balance, the sample-path form of Little's law, work conservation | Statistics collectors and bookkeeping in any model | Exact per run |
| Steady-state queueing results: M/M/1, M/M/c (Erlang C), M/M/c/c (Erlang B), M/M/c/K, M/M/infinity, M/D/1, M/G/1 (Pollaczek-Khinchine), open Jackson networks, the machine-repair model | The whole stack end to end, including variate generation and output analysis | Statistical |
| Ciw, as a second independent implementation for queueing networks | Routing and network behaviour beyond what closed forms cover | Statistical |
| Published MRG32k3a reference outputs and stream jumps | The random number generator | Exact |

The exact oracles carry most of the weight. Statistical agreement with M/M/1 is necessary, but a kernel with a tie-breaking bug or a resource that occasionally grants out of order can pass it comfortably.

## 3. Design

### 3.1 Time

The kernel is generic over its time type. Two are provided: an IEEE double, as in SimPy, so that traces can be compared bit for bit, and a signed 64-bit count of ticks. Delays must be finite and non-negative. Anything else is an error, which the event list reports at the call site and the process layer reports when the model is finished (section 3.5). Test generators draw durations as integers or as multiples of 1/8, stored in doubles, which keeps every sum in the tests exact and removes floating-point noise from the exact oracles.

The two types can order the same model differently. Ten holds of 0.1 end at 0.9999999999999999 in doubles, before a single hold of 1.0; in ticks the two end at the same instant and the tie-break decides. SimPy accepts integers as well as floats and gives the same two answers (verified). A generic event list ran as fast with ticks as with doubles, so offering both costs a trait with three functions and no speed (verified). This settles OPEN-3.

The choice exists at the level of the event list, `Calendar<T>`. The process layer of section 3.3 runs on doubles only. Its `Process` trait would have to be generic to name the time type of the simulation state it works with, and Blood has no generic traits: `trait Process<T>` is refused with `unsupported construct: generic_trait` (verified). How processes get integer ticks is OPEN-11.

### 3.2 Event order

Executed events follow a total order on the key (time, priority, sequence). Priority has two levels, urgent (0) and normal (1). Sequence is a counter incremented at scheduling time. This is SimPy's rule, adopted so that the two implementations are comparable and so that simultaneous events have a documented, reproducible order.

The two levels are the kernel's tie-break among events at the same time, and model code does not choose them. SimPy 4.1.2 schedules exactly three kinds of event as urgent (verified in its source and by experiment):

- Starting a process, so that a process cannot be interrupted before it has begun.
- Delivering an interrupt, which therefore reaches its target before the target's own timeout at the same timestamp.
- The stop event of `run(until=T)`. A run to time T ends before the ordinary events scheduled at exactly T, and the clock reads T.

The library adopts all three. Priorities between jobs or customers are a different thing. They belong to the priority resources of section 3.5 and can take any number of levels.

### 3.3 Kernel in two layers

The lower layer is an event-scheduling core: a binary-heap future event list with `schedule`, `cancel` (lazy deletion), `step`, `peek`, and `run_until` a time or an event. It is small enough to verify exhaustively and it serves high-volume models directly.

An entry in the event list is plain data: time, priority, sequence, the identifier of the thing to wake, and a tag saying why. It holds no closure. Blood stores only functions that capture nothing, and the type of a stored function cannot declare failures (verified, OPEN-5), so the kernel hands each event to a driver loop that dispatches on the identifier and tag.

The upper layer gives the process view. A process is a value of a model-defined type, usually an enum with one variant per waiting point, that implements a `Process` trait. The kernel takes it out of its slot, passes it to the trait's `step` function with the reason it was woken, and stores the state that `step` returns. In that step the process says what it waits for: a delay, an event, all or any of several events, or a resource. An interrupt is one more reason to be resumed. The kernel is generic over the process type and dispatches statically, since Blood has no dynamic dispatch (documented); a model with several kinds of process wraps them in one enum.

This replaces the design of draft 0.1, in which a process was a Blood task and the library supplied virtual time to the standard `sleep`, `race`, `all` and `with_timeout`. The spike ruled that out (verified, OPEN-1):

- A package cannot implement the scheduling operations of `std.tasks.Tasks`. The compiler reserves them for the standard library and for a local FFI package that needs `std.Unsafe`.
- `std.tasks.Tasks.Deterministic` gives virtual time only under `blood test --engine vm`. In a compiled binary its forks run inline, the simulated clock stays at zero and `sleep` waits on the wall clock. `blood run` has no VM engine.
- The VM is a test tool with fixed budgets. A workload of 100 processes making 100 holds each ran. One of 100 processes making 300 holds each exhausted a 64 MiB cap, and one of 4,000 processes hit a depth limit.

A prototype of the state-machine design compiled and ran on 0.0.28. A single-server FIFO queue of 2,000 customers matched the Lindley recursion exactly for eight seeds, on both the native and the VM test engine. A release build ran one million customers, 2.85 million events, in 38 ms on an Apple M1 Pro when each arrival schedules the next, as a source process does. With all million arrivals placed on the event list beforehand the same run took 521 ms, because every heap operation then works on a list of a million entries. Every waiting time equalled the recursion in both cases.

The same queue was then run in SimPy 4.1.2 on identical inputs. For one million customers every waiting time agreed between SimPy, the prototype and the recursion. SimPy's event loop took 6.2 seconds, about 160 times as long as the prototype's 38 ms. That ratio will shrink: the prototype has no cancellation, trace, condition events or statistics. It is also one model with one resource, compared on waiting times and not on traces, so it is a first data point for section 4.4 and no more.

The library's own process layer was measured on 30 December 2026 with the same model on the same inputs (`examples/queue`: a source process, the customers and one server), in a release build on the same machine. One million customers make 4,000,001 wakes, and the event loop took 184 to 199 ms over three runs. Five million customers took 1,146 ms. SimPy 4.1.2, run again for this comparison, took 5,547 ms for one million customers, about 30 times as long. (Before a release became an event of its own, see section 3.5, the same run took 127 to 130 ms.) Both programs gave the same total wait (12889729.0) and the same position-weighted wait (6470824160102.0), and neither had a waiting time that differed from the Lindley recursion (all verified). The prototype was faster because it did less: its kernel had no grants as events, no trace hooks and no observations. This is still one model on one machine. These are the times of M2. The M3 kernel does more for each request and was slower at first; after the changes in `docs/performance.md` it takes about 120 ms for one million customers (verified). Since 31 December 2026 the customers of the example end when they leave, which is one more event for each; the same run takes about 127 ms and 93 MB instead of 111 ms and 220 MB (verified).

The experiments are in the repository under `spike/`, and `spike/run.sh` reproduces them.

The cost is readability. A SimPy process reads from top to bottom, while the same process as a state machine is a `match` on its state. Two things could bring straight-line process code back, and both are deferred:

- A thread-backed adapter, in which a process is a `std.tasks.PoolTasks` task that blocks between holds and sits behind the same `Process` trait. Measured on the same machine, it allows at most 253 processes at once and executes between 150,000 and 200,000 holds a second. Each task reserves an 8 MiB stack, and blocked tasks do not resume on WebAssembly (both documented), so the adapter would not be available there.
- Native fibers in a future Blood release.

### 3.4 Services

Model code declares what it needs and never reaches for globals.

The simulation state itself (the clock, the event list, the resources and the input series of section 3.5) is passed to model code as an explicit `mut` parameter, as in the prototype. Draft 0.1 proposed a simulation service instead. The one stateful layer inspected in Blood's standard library, its test clock, keeps its state behind a shared mutex. If that is the only way for a layer to hold mutable state, a simulation service would put a lock on every scheduling call.

That is the only way: a layer may not hold a `mut` borrow (documented), and a layer written for the spike had to keep its state behind a shared mutex to compile. A random stream held that way took about 9 ns a draw against 1 ns for the same generator in a field of the simulation state (verified). The named random streams and the trace sink are therefore fields of the simulation state. This settles OPEN-7.

Services remain the right tool for what is called rarely and where a model should not care who is on the other end. The candidate is a wall-clock driver for emulation against live equipment, which paces the event loop without any change to model code. A package may define its own layer for `std.sys.Clock` (verified).

### 3.5 Resources

| Construct | Behaviour |
| --- | --- |
| `Resource(capacity)` | Units seized and released; FIFO queue |
| `PriorityResource` | `sim.add_priority_resource` and `sim.request_with(r, pid, priority, preempt)`. The queue is ordered by priority (the smallest first), the time of the request, requests with `preempt` before those without, and the order of the calls. A plain `request` has priority 0 and `preempt` |
| `PreemptiveResource` | `sim.add_preemptive_resource`. The first request in the queue, if it has `preempt`, takes the unit of the user with the greatest key, if that is greater than its own. The user is woken with `Wake.Preempted { resource, by, since }` and still has to release its `Unit` or leave its request, which frees nothing but makes a release event, as in SimPy |
| `Container` | A level between 0 and a capacity, which can be infinite. `sim.fill` and `sim.draw` are SimPy's `put` and `get`. Two first-in-first-out queues; one event serves as many as it can from the head of one, and the first that cannot be served blocks the rest |
| `Store` | At most `capacity` items, which leave in the order in which they came. An item is a key and a handle, `{ key: f64, handle: u64 }`. `sim.put` and `sim.get` are SimPy's; two first-in-first-out queues, and one event serves one operation at most. A get that is served as its process gives up or is interrupted loses its item, as in SimPy |
| `FilterStore` | A `Store` with `sim.get_where`, which takes the oldest item with a given key, a key in a range or a given handle. A get that finds none keeps its place and blocks nobody, and one event serves every get it can. A filter for a store of another kind is the model error `NoFilters` |
| `PriorityStore` | A `Store` that hands out the smallest key. Equal keys leave in the order of Python's `heapq`, which is not that of arrival; puts that wait for room enter in the order of the calls |

All of these are built, `Resource` in M2 and the others in M3, in `resource.blood`, `priority.blood`, `container.blood` and `store.blood`. Sections 4 and 5 of `docs/m3-design.md` describe the parts they share and what each does.

**Units.** A unit of a resource is a linear value of type `Unit` that must be released exactly once. It is stored in the state of the process that holds it. A transition that leaves the holding state without releasing the unit, as a process might when it balks, reneges or is interrupted, is rejected by the compiler (verified: `linear_not_consumed`). Blood lets only the package and namespace that declare a linear type construct it or take it apart (documented), so a model can neither forge a unit nor drop one. It can keep the unit in a state or hand it to `Sim.release`, and nothing else.

Every state that holds a unit names it, so the code that handles an interrupt in that state has to say what happens to it. OPEN-2 asked what happens to a token held by the losing branch of a `race`. The design no longer uses `race`, and the rule above covers the cases that question was about.

**Grants.** A grant is always an event. `Sim.request` never hands over a unit itself, not even when one is free. When a unit is free the kernel schedules a normal-priority event at the current time; when none is, the process queues, and the event is scheduled at the time a unit is released to it. The process is woken with `Wake.Granted` and takes the unit with `sim.collect()`. Draft 0.3 implied that a request which can be met at once yields its unit at once. The rule now matches SimPy 4.1.2, where granting a request calls `succeed()`, which schedules the request's event at the current time with normal priority (verified in its source).

**Releases.** A release is an event too. `Sim.release` frees the unit at once, so `in_use` drops in that step, but the next process in line is granted only when the release event is processed, after everything the releasing process schedules in the same step; and one request or one release grants at most one waiting process. Both rules are SimPy's (`resources/base.py`: a release event carries the callback that triggers the queue, and the trigger stops after one grant). The first version of M2 granted the next in line inside `release`. An independent review compared 5,000 random models with three resources against SimPy: the order of grants differed in 1,649 of them and the times of grants in 32. With one first-come-first-served queue the two rules cannot be told apart, which is why every oracle of section 4.2 passed. A model with two resources shows it: a process that releases the first resource, pauses for zero time and then requests the second reaches the second before the process that was waiting for the first (SimPy gives 5 and 15; the first version gave 15 and 5; verified in both). Release events wake no process, are not counted in `Report.events` and are not written to the trace, though each takes a sequence number.

**Tickets.** `Sim.hold` and `Sim.request` return a ticket, and the wake that ends the wait carries the same ticket: `Wake.Held { ticket }`, `Wake.Granted { resource, ticket }`. A process may therefore wait for several things at once and tell which of them happened. A wait can be given up. `Sim.cancel` takes a hold off the event list, which SimPy cannot do: there an abandoned timeout still happens and moves the clock. A request can be given up in SimPy's two ways, `cancel()` and leaving the `with` block, which are `Sim.cancel` and `Sim.leave`. They differ in two respects (rules 1.2 to 1.6 of `docs/simpy-semantics.md`). `leave` makes a release event, which serves the queue once, and it also takes back a unit that has been granted without the process having heard of it. `cancel` does neither: it returns `false` if the request has been granted, and the unit still arrives. In SimPy such a unit is lost. Reneging is a request and a hold in one step, where the first wake ends the other wait (`renege_tests.blood`). `docs/m3-design.md` has the reasons for this and the following decisions.

**Interrupts.** `sim.interrupt(target, cause)` makes an urgent event at the current time, and the target is woken with `Wake.Interrupted { cause, by }`. The interrupt takes the target away from its holds: they still happen, as in SimPy, and wake nobody. `sim.rejoin(ticket)` waits for such a hold again, and says `false` if it is over, in which case the process goes on in the same step (SimPy: yielding the same timeout a second time). A request is different: it stays in its queue, as in SimPy, and its grant will still wake the process, unless the process cancels it. SimPy grants the unit to a process that no longer listens, and nobody ever gives it back (verified, rule 2.4 of `docs/simpy-semantics.md`); here a process that ignores the grant ends the run with `UncollectedGrant`. `machine_tests.blood` has the classic machine that breaks down, with times worked out by hand; `spike/simpy/machines.py` gives the same times.

**The end of a process.** A process that calls `sim.end(pid, value)` in its last step is never woken again, whatever it was waiting for. Its end is a normal event, made when that step returns, and wakes the processes that called `sim.await_end(target, pid)` with `Wake.Ended { process, value, ticket }`. SimPy knows that a process is over because its generator returned; a state machine has to say it. A process that never calls `end` counts as alive.

**Signals.** A signal is an `env.event()` of SimPy: it happens once and any number of processes can wait for it. `sim.fire(signal, value)` makes one normal event, and that wakes all who called `sim.wait(signal, pid)`, in the order in which they began to wait and with no other event in between. A process that waits for a signal whose event is over is stepped again as soon as its step returns, as a SimPy process goes on without a pause when it yields an event that has been processed.

**Conditions.** `sim.any_of(pid, tickets)` and `sim.all_of(pid, tickets)` combine waits, conditions included, and return a ticket. The members no longer wake the process; when the condition is met, it makes an event of its own, and that wakes the process with `Wake.Met { ticket }`. `sim.happened(ticket)` tells which members have happened, and `sim.collect_for(ticket)` hands over the unit of a request among them. As in SimPy, nothing is cancelled when a condition is met, what happens between the decision and the wake counts too, and an inner condition that is not met before the outer one never will be. A unit that a condition brought and the process did not collect is an `UncollectedGrant`. A ticket can be in several conditions, and after an interrupt a process can go back to a condition or to a part of it (`docs/m3-design.md`, section 2).

**Containers.** `sim.add_container(capacity, level)` makes one, `sim.fill(c, amount, pid)` and `sim.draw(c, amount, pid)` return tickets, the wakes are `Filled` and `Drawn`, and `sim.level(c)` reads the level. The behaviour is SimPy's, rules 8.1 to 8.11 of `docs/simpy-semantics.md`, including what looks accidental there: cancelling the operation that blocks a queue serves nobody, a draw that was served before its process gave up or was interrupted loses its amount, and a fill larger than the capacity blocks the fills behind it for ever. A fill is served if `capacity - level >= amount` in floating point, so a level can pass the capacity by a rounding error (1.7, 0.6 and 1.1 in `container_tests.blood`). Beyond SimPy, an amount, a capacity or a level that is not a number is a model error, and so is an infinite amount, which can leave the level not a number; SimPy accepts both.

**Creating processes.** A process creates another with `sim.spawn(mut born, child)`. `born` is a list that the kernel passes to `step`, and the kernel adds the children to the model after the step. A new process starts at the current time, before the normal events of that time (section 3.2). Its start and every grant are events at the current time, which cannot fail because they take no delay.

**Model errors.** A `Model` owns its processes, which can hold units, so it is linear too. A `?` between `Model.new` and `Model.finish` would leak the model on the failing path, and the compiler refuses it (verified: `linear_not_consumed`). For this reason no function on a `Sim` or a `Model` can fail except `Model.finish`. The first error a model makes is kept, ends the run, and comes out of `finish`, which is declared `fails { ModelError }`:

- `BadDelay { pid }`: a process asked to hold for a negative or non-finite time.
- `UncollectedGrant { pid, resource }`: a process was granted a unit and did not collect it. The unit goes back to the resource.
- `BadCapacity`: a resource was created with no units, or a store without room.
- `RunIntoPast`: `run_until` was given a time earlier than the clock, or one that is not a number.
- `OutOfSeries { series, index }`: a process read or changed a value past the end of a series.
- `UnknownProcess { pid }`: a hold, a request or a question about its end named a process that does not exist, or a process was spawned through the simulation state outside a step.
- `ActsForOther { pid, other }`: the step of a process asked for a hold or a request in the name of another process.
- `NotYourTicket { pid, owner }`: the step of a process used the ticket of another process.
- `UnknownTicket { pid }`: a ticket was used that names nothing in this model. It is from another one.
- `EndedProcess { pid }`: a process that has ended was interrupted, or asked for a wait or its end in its last step after it had ended.
- `SelfInterrupt { pid }`: a process interrupted itself.
- `FiredTwice { signal }`: a signal was fired for the second time.
- `UnknownSignal { signal }`: a signal was named that the model does not have.
- `UnknownResource { resource }`, `UnknownContainer { container }`, `UnknownStore { store }`, `UnknownSeries { series }`: a call named one that the model does not have.
- `BadContainer`: a container was created with a capacity that is not greater than 0, or a level that is not between 0 and the capacity.
- `BadAmount { pid }`: a process wanted to fill or draw an amount that is not greater than 0, or is infinite.
- `NoPriorities { resource }`: `sim.request_with` named a resource made with `sim.add_resource`, which has no priorities.
- `NoFilters { store }`: `sim.get_where` was given a filter other than `Any` for a store that is not a filter store.
- `FullStore { store }`: `sim.stock` was given an item for a store without room for it.
- `BadSpawn { pid }`: the step of a process put a child into its `born` list by hand.

`Sim.failure` tells a model whether it has failed before it is finished. Two differences from SimPy are deliberate. `run_until(now)` is allowed and runs the urgent events of the current instant, where SimPy raises an error for any time not after the clock. And a second `run_until` stops at exactly its time, where SimPy computes `now + (at - now)` and can stop one unit in the last place later (for 0.3 and then 0.9 it stops at 0.9000000000000001); a run made in segments at times that are not exact in binary will therefore not match SimPy bit for bit in M3's differential tests, and those tests have to allow for it.

**Ending a run.** A run that stops at a time horizon leaves processes in the middle of their work, some of them holding units. Process state may be linear, so the run ends by consuming every process: the process trait has a second function, `close`, which a model writes for its process type and which `Model.finish` calls on every process, whether or not it had finished its work. `close` receives the simulation state, and a state that holds a unit has to hand it back there, because the compiler accepts nothing else. In the prototype, a queue stopped in the middle of its run had every unit back after closing, for eight seeds, and the customers already served had the waiting times of the full run (verified). This settles OPEN-8. `finish` returns a `Report` with the final time (`now`), the number of wakes executed (`events`), the number of processes that still waited for something, be it a hold, a unit, a signal, the end of a process or a condition (`unfinished`), the number of units taken back from processes (`units_reclaimed`), the values noted with `sim.observe` (`observations`) and the canonical text of the trace (`trace`).

**Series: inputs and shared numbers.** The simulation state can hold lists of numbers for a model, such as arrival times or service times: `Sim.add_series` stores one, and `Sim.series_len` and `Sim.series_value` read it. `Sim.set_series_value` changes a value, so a series is also where a model keeps a number that several processes change. They exist because of a cost in Blood 0.0.30. When `match move` takes apart a value whose type contains something linear, as every process state that can hold a `Unit` does, only the binding written last in the arm's pattern is moved out. Every owned binding before it is deep-copied: a `Vec`, a `str`, a `Map`, a `Box` with its contents, or the `Vec` inside a linear struct. The order of the fields in the declaration does not matter, and a type with nothing linear in it is not affected (verified: `spike/copies` has the 20-line case, and `spike/run.sh` shows the copy with a copy budget). The first version of the example kept its two input lists in the state of the source process. A profile of it with `blood profile --alloc` attributed 60,002 list copies to the `match move` line for 30,000 customers, so every arrival copied both lists and the run was quadratic: 100,000 customers took 3.9 s and 1,000,000 took 432 s. With the lists in series, 1,000,000 take 128 ms (all verified). Blood's own agent skill lists "`match` copies enum payloads" among its pitfalls, without the conditions (documented); nothing in Blood's reference material states the rule, and `blood lint` does not report the case. It looks like a defect in the compiler and not a design decision, since it copies the contents of a linear value. A state may therefore own one buffer without cost if the pattern binds it last, and several if they sit in one struct bound last. The library does not rely on that: the rule is easy to break by reordering a pattern, a nested pattern copies even the last binding, and the copy budget of the tests counts list copies but not string copies (all verified). The rule for models stays that a state carries copyable values, ids and units, and that lists live in series.

The rule for models is that a process state carries copyable values, identifiers and units, and nothing that owns a buffer. A test in `examples/queue/bank_tests.blood` guards the example with `@budget(max_buffer_copies: 2)`, the two being copies that the example makes on purpose before the run. With the budget set to 0 the test trapped with `buffer_copy_budget_exceeded` (verified), so the budget is enforced and the test can fail. Series hold numbers only; typed data shared by all processes is OPEN-12.

The processes of the example, a single-server queue. This is the code of `examples/queue/bank.blood`, which is compiled and tested in the repository:

```
/// The processes of the model. One enum covers the source and the customers; each variant
/// is a point at which a process waits.
pub linear enum Actor {
    /// Waiting for the arrival of customer `next`. The inputs are series held by the
    /// simulation state; a state names them and carries only small values, because it is
    /// taken apart on every wake.
    Source { next: u64, gaps: simpulse.SeriesId, services: simpulse.SeriesId, server: simpulse.ResourceId },
    Arriving { id: u64, service: f64, server: simpulse.ResourceId },
    Queued { id: u64, arrived: f64, service: f64 },
    /// Being served. The unit is linear, so this state cannot be left without releasing it.
    Serving { unit: simpulse.Unit },
    Done,
}

impl simpulse.Process for Actor {
    fn step(move a: Actor, wake: simpulse.Wake, pid: u64, mut sim: simpulse.Sim, mut born: Vec<Actor>) -> Actor {
        match move a {
            .Source { next, gaps, services, server } => {
                let i = next
                if wake != simpulse.Wake.Start {
                    sim.spawn(mut born, Actor.Arriving { id: i, service: sim.series_value(services, i), server })
                    i += 1
                }
                if i == sim.series_len(gaps) { return Actor.Done }
                sim.hold(pid, sim.series_value(gaps, i))
                Actor.Source { next: i, gaps, services, server }
            }
            .Arriving { id, service, server } => {
                sim.request(server, pid)
                Actor.Queued { id, arrived: sim.now(), service }
            }
            .Queued { id, arrived, service } => match sim.collect() {
                .Some(unit) => {
                    sim.observe(id, sim.now() - arrived)
                    sim.hold(pid, service)
                    Actor.Serving { unit }
                }
                .None => Actor.Queued { id, arrived, service }
            },
            .Serving { unit } => {
                sim.release(move unit)
                Actor.Done
            }
            .Done => Actor.Done
        }
    }

    fn close(move a: Actor, pid: u64, mut sim: simpulse.Sim) {
        match move a {
            .Serving { unit } => sim.release(move unit),
            .Source { .. } => {}
            .Arriving { .. } => {}
            .Queued { .. } => {}
            .Done => {}
        }
    }
}
```

`step` takes the state by value and returns the next state, so a process is one `match` and nothing else. Draft 0.2 had the process swap its own state out and back in, three lines that every process would have repeated. The kernel now does the swap, keeping each process in an optional slot. On the prototype's queue the two shapes ran at the same speed, within 5% over five million customers (verified). This settles OPEN-9 without helper functions or derived code.

### 3.6 Randomness

The generator is MRG32k3a with streams and substreams, the standard in the simulation literature. It has published reference outputs and exact jump-ahead, which makes it verifiable and gives each source of randomness in a model its own independent stream. Each replication advances every stream to its next substream.

Variates are generated by inversion wherever a usable inverse exists, because inversion consumes exactly one uniform per variate and is monotone, which keeps streams synchronized under common random numbers and antithetic variates. The first release covers deterministic, uniform, exponential, triangular, Erlang and gamma, Weibull, lognormal, normal, and empirical discrete and continuous distributions.

A stream can also be backed by a tape, a pre-generated sequence of variates read in order. Tapes are how the differential tests give SimPy and this library identical inputs.

### 3.7 Statistics and experiments

Collectors are a tally for observation-based measures, a time-weighted collector for time-persistent measures, and counters. The experiment runner executes independent replications in parallel, applies warm-up truncation, and reports means with confidence intervals across replications. Batch means for single long runs is deferred.

The runner asks for `std.tasks.Tasks`, and the application's `main` provides `std.tasks.PoolTasks`, because Blood refuses a fetched library that provides it itself (documented). Each replication owns its whole simulation state, so workers share nothing. On WebAssembly tasks run in turn (documented), so replications run one after another there.

### 3.8 Trace

Every executed event can be written to a trace sink as (time, priority, sequence, kind, process, resource, detail). The trace has a canonical text form. The detail depends on the kind of event: who sent an interrupt or took a unit away, which signal fired or which process ended. After an operation on a container it is the level, as the bits of the number; after a put the number of items in the store; after a get the item, as its handle exclusive-or the bits of its key, which is the handle alone if the key is 0. So two runs in which other amounts are moved or other items handed over have different traces, except for rare pairs of a key and a handle that give the same number. All exact oracles compare traces or quantities derived from them.

## 4. Verification plan

### 4.1 Invariants checked by property tests

Blood's test runner generates random inputs from a seed and shrinks failures to minimal cases (documented), so each of the following is stated once and exercised over generated models (random numbers of sources, resources, capacities, routings, and integer-valued durations). The library uses no tasks or fibers in its kernel, so these tests run on both of Blood's test engines, native and VM.

- The clock never decreases, and no event executes before its scheduled time.
- Each executed event is the first, by (time, priority, sequence), of the events pending when it executes. The executed events of a whole run are sorted by time but not by the full key: an urgent event scheduled for the current time runs after a normal event that has already run at that time.
- Units in use never exceed capacity. The level of a container is never negative. With amounts that add up exactly, such as whole numbers, it never exceeds the capacity either; with others it can be the next floating-point number after the capacity, and no more (section 3.5).
- Every seize is matched by exactly one release by the end of a run that drains.
- Arrivals equal departures plus entities in the system, at every event.
- A FIFO resource serves requests in arrival order; a priority resource without preemption never serves a lower priority while a higher one waits.
- The time-weighted integral of units in use equals the sum of completed holding times plus the elapsed part of holds in progress.
- The time-weighted mean number in system equals the arrival rate times the mean time in system when both are computed over the same finite window with the standard boundary correction.
- The same seed yields a byte-identical trace, on every run, with any number of worker threads.
- A cancelled event never executes, and cancelling it changes nothing else.
- The production event list and the naive reference kernel produce identical traces for any sequence of schedule, cancel and step operations.

Two of these invariants are tested directly on the resource in M2 (verified): 1,000 random queues are stopped at a random time and inspected, then run to the end and inspected again. Units in use never exceed capacity, nobody waits while a unit is free, and at the end every unit is back. Planting a grant at capacity plus one in the real resource, or a release that wakes nobody, makes that test fail. The invariants on time-weighted integrals wait for the statistics of M4.

M3 adds the same for resources with priorities, with and without preemption, and for containers: 2,000 random crowds each, stopped between two instants and inspected (verified). For a container the test also checks that nobody is first in line for something that is possible, and with whole amounts that the level is what went in less what went out. A filter store is compared with a list that tries every get on every item, over 60 random sequences of 500 calls. Plain stores and priority stores have no such test of their own; the differential test covers them.

The heavy queue tests of sections 4.2, 4.3 and 4.8 do not run on the VM engine. Its step budget is too small for them (verified: 14 tests ended with `step_budget_exceeded`). They are tagged `slow` and CI skips that tag on the VM, where a shorter test applies every check of section 4.3 to 15 cases each. CI also skips one `native-only` test there, which counts buffer copies: the VM makes some that compiled code does not. The native and release runs include everything.

### 4.2 Exact oracles from queueing recursions

For generated arrival and service sequences, the simulated waiting time of every customer in a single-server FIFO model must equal the Lindley recursion, and in a c-server FCFS model must equal the Kiefer-Wolfowitz recursion. With durations that add up exactly in doubles the comparison is equality, not tolerance.

Both recursions are built, in `oracle_tests.blood`. Every time in a generated case is a multiple of 1/8. The tests are:

- Checks of the recursions themselves: small cases computed by hand, and agreement of Kiefer-Wolfowitz with one server and Lindley on 500 random cases.
- A property test that a single-server queue has exactly the waiting times of the Lindley recursion, on 2,000 random cases of up to 60 customers.
- The same for Kiefer-Wolfowitz with one to four servers, on 2,000 cases. This is the first of the checks in section 4.3.
- An exhaustive test over all 67,860 cases with up to four customers and up to three servers, where gaps between arrivals are 0, 1/2 or 1 and services are 0, 1/2, 1 or 3/2.
- A test that the random cases do reach queues, simultaneous arrivals, arrivals at the moment a server becomes free, and runs in which nobody waits.

### 4.3 Metamorphic relations

Metamorphic testing fits simulation well, because for most models the correct output is unknown while the relation between two runs is known.

| Transformation of the model or input | Required relation between the two traces | Kind | Built |
| --- | --- | --- | --- |
| Multiply every duration by a power of two | Every timestamp is multiplied by the same factor; order and counts unchanged | Exact | M2 |
| Add a constant to every external arrival time | Every timestamp shifts by that constant | Exact | M2 |
| Replace a hold of a + b by a hold of a followed by a hold of b | Observable events are unchanged | Exact | M2 |
| Permute entity identifiers | Traces are equal up to the same permutation | Exact | M2 |
| Add a resource nobody requests, or a source with no arrivals | Trace unchanged | Exact | M2 |
| Extend the run horizon from T to a later T' | The first trace is a prefix of the second | Exact | M2 |
| Change the seed of one stream | Variates drawn from every other stream are bitwise unchanged | Exact | M4 |
| Change the number of worker threads or the order of replications | Results bitwise unchanged | Exact | M5 |
| In a G/G/c FCFS queue with service times attached to customers, add a server | No customer's waiting time increases | Exact, inequality | M2 |
| In the same queue, lengthen one service time | No customer's departure time decreases | Exact, inequality | M2 |
| Replace two Poisson sources of rates a and b by one of rate a + b | Output measures agree in distribution | Statistical | M4 |
| Set all variability to zero with utilization below one | All waiting times are zero | Exact | M2 |

The two monotonicity relations hold for FCFS queues without priorities, preemption or routing. They must not be asserted for general networks, where adding capacity can lengthen completion times (the scheduling anomalies known from Graham's work).

The nine relations marked M2 are built for queues in `relations_tests.blood`. Together with the Kiefer-Wolfowitz oracle and the identity departure = arrival + wait + service they make eleven checks. Each check is a function of a queue and a random tape, so the same check can be applied to the simulator and to a faulty queue (section 4.8). The checks compare the waiting time and departure time of every customer, not whole traces. Some rows of the table are narrower in the tests than in the general statement:

- Permuting identifiers means creating the customers in another order. It is checked only on cases in which no two customers arrive together, because the order of creation is what breaks such ties.
- The unused parts are a resource nobody requests and a process that does nothing.
- The horizon relation compares a run up to a time T with the full run: the first must be exactly the part of the second before T.
- The last row is a steady flow of evenly spaced customers with equal services that the servers can keep up with.

### 4.4 Differential testing against SimPy

A scenario is described in a small JSON format: sources, resources and stores with their disciplines, the routing of each entity class, interrupt and reneging rules, and one variate tape per stream. A Python harness builds the equivalent SimPy model, and both sides emit canonical traces.

Scenarios are generated randomly and shrunk on failure. Comparison is exact on times and on each entity's own event sequence. The relative order of simultaneous events belonging to different entities is compared only where SimPy's ordering rule determines it; elsewhere the two traces are normalized before comparison. Establishing that boundary precisely is part of milestone M3.

The `compare` function of Blood's `verify` package shrinks differential failures (documented) and is the intended driver.

A first, narrower version exists since M2 (verified): `differential/` generates random models from a seed on both sides with the same integer generator, 2 to 5 processes, 6 resources of capacity 1 or 2 (3 plain, 2 that preempt, 1 with priorities only), a container of 5 and 6 stores (each of the three kinds with a capacity of 2 and of 8), each process a program of steps. Half of the models have 3 or 4 more processes that compete for one resource that preempts. Each side logs every wake of a process and every release in the order it happens, with process, step and time, and `differential/run.sh` compares the logs line by line, so the order of events at one instant is compared and not only their times. The steps are holds (some of zero length), requests, nested requests, releases, requests with limited patience, with and without a condition, two requests at once, signals fired and waited for, waits for the end of a process, nested conditions, fills and draws of 1 to 4 on the container (on their own, with a time limit, or both at once), puts and gets with keys of 0 to 3 and all four filters (on their own, with a time limit, or two in one condition), and interrupts, after which the target gives its wait up in one of the two ways or goes back to it. Requests for the last three resources have a priority of 0 to 2, with or without `preempt`. A process that loses a unit gives it back at once or later, and does with its wait what it would do after an interrupt. The models without rivals also have two or three processes that tie random conditions out of whatever they have asked for, and go back to any part of them after an interrupt (`knots.blood`). A last process fires at time 9 the signals that nobody has fired, moves what is stuck in the stores, and empties the larger ones, so that the order of what is left in them is compared too. It has no JSON scenarios and no shrinking; when models differ it shows the one with the shortest log. It was shown able to fail, first with the release rule of the first version of M2 (1,506 of 5,000 models differed) and since then with faults planted for each new step; section 4.8 lists them. It runs in CI.

The tests reach SimPy through files. The Python harness writes SimPy's traces beforehand, the traces are committed, and the tests read them; CI regenerates them and fails if they differ from what is committed. A native-engine test can also start a child process, so the tests could run Python themselves (verified), but then `blood test` would need a Python environment and would stop being reproducible from the repository alone. Both routes need `std.sys.Host`, which the VM engine refuses (verified), so the differential tests run on the native engine only. File paths in a test are relative to the directory `blood test` was started in, not to the package (verified), so these tests run from the repository root. This settles OPEN-10.

### 4.5 Statistical tests against queueing theory

Statistical tests fail by chance unless designed not to. The continuous-integration suite therefore uses fixed seeds, which makes it deterministic, with acceptance bands computed from the analytical value and a confidence level of 1 - 10^-6. A separate scheduled job runs many fresh seeds and applies a sequential test with an explicit budget for false alarms across the whole suite.

Initial-condition bias is handled by warm-up truncation, moderate utilizations (0.5 to 0.8) and long runs. One test checks the output analysis itself: over a thousand replications of an M/M/1 model, the nominal 95 percent confidence intervals must cover the analytical mean at a rate consistent with 95 percent.

### 4.6 Random numbers and variates

The generator must reproduce the published MRG32k3a outputs and stream and substream starting states. Each inversion routine is compared at fixed uniforms against values computed to high precision, within a stated number of units in the last place. Goodness-of-fit tests (Kolmogorov-Smirnov, Anderson-Darling, chi-square for discrete cases) and moment checks run in the scheduled job at very small significance levels.

### 4.7 Model checking

Blood's `verify` package explores every reachable state of a finite model. It is applied to the resource protocols in small configurations, up to three processes and two units, over all orderings of simultaneous events. The properties are that no request is lost or granted twice, that capacity is never exceeded, that FIFO order is respected, that preemption and interruption leave no orphaned hold, and that a process that reneges or is interrupted always returns its token.

### 4.8 Checking the tests

A suite that cannot detect bugs proves nothing, so a fixed set of deliberate faults is maintained, and each must be caught: a tie broken by last-in-first-out order, a release skipped on cancellation, a grant issued at capacity plus one, a time-weighted integral using the wrong interval endpoint, a stream that shares state with another, and an off-by-one in the warm-up cut.

The `verify` package has `breaks` and `assert_all_break` for checks of this kind, and M1 uses them (verified). The kernel's faults are switches on a test-only kernel, one line each: a last-in-first-out tie, priority ignored, a cancel that keeps the event, a cancel that drops a second event, a clock that step does not move, a delay counted from time zero, a stop ordered as a normal event, a peek that removes, and a trace that leaves out urgent events. Each is caught twice, once by comparing with the reference kernel and once by the invariants of 4.1 alone. A kernel with no fault switched on passes both, and adding it to the list of faults makes the tests fail, which is the check that the checks can fail.

M2 does the same for queues. `queue_mutant_tests.blood` has a second queue, written without an event list: it walks the customers in order of arrival and gives each the server that is free first. With no fault switched on it agrees with the simulator on 2,000 varied cases, which include other creation orders, spare resources, split services and horizons. It has eleven faults:

- The queue is served last-in-first-out.
- The resource hands out one unit too many.
- The third unit handed out is never released.
- A unit is returned as soon as it is handed out.
- A customer who had to queue gets the unit 1/8 late.
- Nothing is served before time 1.
- Of the customers waiting, the one with the lowest pid is served first.
- The resource takes its capacity from the spare resource, when there is one.
- A run up to a horizon includes what happens at exactly that time.
- A resource with more than three units behaves as if it had one.
- Every hold in service takes 1/8 too long.

The tests in `queue_faults_tests.blood` require that every fault is caught by a check of section 4.3 and that every check catches a fault. They also show why the relations are needed beside the oracle. The oracle alone catches eight of the eleven: the first six, the tenth and the eleventh. The other three are invisible to it, and each is caught by a relation: serving the lowest pid first by permuting, confusing two resources by the spare resource, and the inclusive horizon by the horizon relation.

The harness itself was shown able to fail (verified). A last-in-first-out queue planted in the real resource failed 7 tests, and a grant at capacity plus one planted there failed 9. A mutant without a fault, added to the list of faults, failed with "QFault.None survived".

Of the list at the head of this section, the tie, the grant at capacity plus one and the skipped release are covered. The skipped release exists only in the second queue, as the third unit that is never released, because in code that uses the library it does not compile: units are linear. The other three faults concern statistics, random streams and warm-up truncation, which belong to M4 and M5.

The differential test of section 4.4 is checked by faults planted in the library, one at a time, and reverted. On 5,000 models:

| Fault | Models that differ |
| --- | --- |
| `cancel` of a queued request makes a release event | 12 |
| `cancel` takes back a request that has been granted | 540 |
| `leave` of a queued request makes no release event | 15 |
| `leave` of a granted request loses its unit | 373 |
| A cancelled request at the head of the queue swallows a release | 734 |
| A cancelled hold still wakes the process | the program stops at an assertion |
| An interrupt is a normal event | 2,865 |
| Interrupts are delivered last first | 623 |
| An interrupt leaves the target waiting for its hold | the run ends in a model error |
| An interrupt wakes a process that has ended | the program stops at an assertion |
| A signal wakes those who wait for it last first | 590 |
| Going back to a signal keeps the place in the line | 54 |
| The event of a signal is urgent | 630 |
| Waiting for a signal that is over never ends | 3,206 |
| The event of a condition is urgent | 3,373 |
| An inner condition outlives the outer one | 315 |
| A request that lost in a condition is granted without a wake | the run ends in a model error |
| A condition or a signal wakes a process that was interrupted | the program stops at an assertion |
| `happened` is true for a request that is granted and not processed | the program stops at an assertion |
| Conditions: of the conditions that a ticket is in, only the first hears of it | 1,074 |
| Conditions: a ticket leaves the others when it joins a new one | 1,075 |
| Conditions: only the end of the first condition around it kills an inner one | 1 |
| Conditions: `any_of` with one member that is over is not met | 779 |
| Conditions: a member of a dead condition cannot be used again | 7 |
| Conditions: a unit that comes for a condition wakes a process that is away from it | 3 |
| Conditions: a `cancel` that comes too late is not noted | the program stops at an assertion |
| Conditions: giving one up before it is decided kills the inner ones | 0; one unit test fails |
| Conditions: giving one up after it is decided saves the inner ones | 0; one unit test fails |
| Conditions: `rejoin` that returns `false` does not count as having been told | 0; three unit tests fail |
| A process that was ended before its start starts all the same | 0; one unit test fails |
| Container: an operation that fits is served past a blocked head | 661 |
| Container: cancelling an operation scans its queue | 131 |
| Container: a fill fits if `level + amount <= capacity` | 0; two unit tests fail |
| Container: a fill fits only if there is more room than it needs | 1,782 |
| Container: the event of an operation scans its own queue, not the other one | 1,069 |
| Container: the event of an operation scans no queue | 1,080 |
| Container: a cancelled operation counts as the head and blocks its queue | 664 |
| Container: an amount of 0 or NaN is accepted | 0; one unit test fails |
| Container: a scan serves one operation at most | 51 |
| Container: a fill serves draws in the step that makes it, and a draw fills | 295 |
| Container: a new operation starts no scan if others wait | 585 |
| Container: a new operation goes to the front of its queue | 845 |
| Container: a draw that nobody hears of puts 1 back | 202 |
| Container: an interrupt cancels the operation of its target | the program stops at an assertion |
| Container: the other queue is scanned after the process is woken | 566 |
| Container: a fill larger than the capacity is a model error | 0; one unit test fails |
| Store: a scan lets in every put there is room for | 2 |
| Store: a scan of a plain or a priority store serves every get it can | 6 |
| Store: a scan of a filter store stops after the first get it serves | 3 |
| Store: a get that finds nothing in a filter store blocks those behind it | 620 |
| Store: a get that finds nothing loses its place | 212 |
| Store: a filter store hands out the newest item that fits | 872 |
| Store: the items older than the chosen one go to the end of a filter store | 13 |
| Store: items with equal keys leave a priority store in the order of arrival | 206 |
| Store: of two equal children in the heap, the left one moves up | 233 |
| Store: the event of a put does not scan the gets | 5,000 |
| Store: the event of a get does not scan the puts | 324 |
| Store: a put serves the waiting gets in the step that makes it | 366 |
| Store: a cancelled put counts as the head of the line | 56 |
| Store: a cancelled get counts as the head of the line | 302 |
| Store: cancelling a put scans the puts | 1 |
| Store: a store takes one item more than its capacity | 1,325 |
| Store: the best of the waiting puts enters a priority store first | 38 |
| Store: an item that nobody hears of goes back to its store | 4,998 |
| Store: the other queue is scanned after the process is woken | 538 |
| Store: an operation that has been served can be cancelled | 0; two unit tests fail |
| Store: the upper end of a range of keys does not belong to it | 85 |
| Store: a preemption cancels the operations that its victim waits for | the program stops at an assertion |
| Store: a new get in a filter store leaves the items that have just come in to nobody | 20 |
| Store: a new get in a filter store looks only at the items that have just come in | 1,606 |
| Store: a new get in a filter store is tried before those that wait | 31 |
| Store: a scan of a filter store passes over the first new item | 4,918 |
| Store: the items newer than the chosen one come back in another order | 3 |
| Priorities: the time of the request comes before the priority | 2,295 |
| Priorities: the `preempt` flag is not in the key | 548 |
| Priorities: equal keys are served last first | 354 |
| Priorities: an equal key is preempted (`>=` for `>`) | 425 |
| Priorities: of users with equal keys the last loses its unit | 65 |
| Priorities: the key of a user has the time of its grant | 547 |
| Priorities: a request behind a blocked head preempts | 287 |
| Priorities: a head without `preempt` preempts | 2,162 |
| Priorities: a preemption raises `in_use` | 2,022 |
| Priorities: the winner is granted before the victim is told | 0; one unit test fails |
| Priorities: a scan goes on after a grant | 91 |
| Priorities: the event of a release preempts nobody | 36 |
| Priorities: `by` is the running process and not the one that asked | 21 |
| Priorities: `since` is the time of the request | 1,088 |
| Priorities: a victim that heard of no grant is granted its unit | 205 |
| Priorities: a victim that goes back to its request hears nothing | the program stops at an assertion |
| Priorities: a preempted unit in a condition stays with its ticket | 0; one unit test fails |
| Priorities: leaving a lost request before the event of its grant makes no release event | 0; one unit test fails |
| Priorities: leaving a lost request after the event of its grant makes no release event | 1 |
| Priorities: releasing a lost unit makes no release event | 28 |
| Priorities: releasing a lost unit frees one | the program stops at an integer overflow |
| Priorities: a cancelled request at the head swallows a scan | 717 |
| Priorities: a resource with priorities only preempts | 122 |

The use of records again (`docs/m3-design.md`, section 7) has faults of its own, which these short models cannot show. `differential/churn.sh`, 40 models of 3,000 rounds each, finds all seven that were planted (verified): the serial number of an ask is ignored; a wait that a condition still listens for is taken; a wait that has lapsed counts as over; the values of a page of signals count as equal when they are not; and a page goes although one process in it is alive, the end of one has not been told, or a signal in it is still to be told. The last three stop the program at an assertion, and only with the pages of 2 records that the script uses the second time.

`differential/trees.sh` compares 5,000 models about conditions inside conditions twice, the second time with calls of `sim.cancel` that SimPy lacks (`docs/m3-design.md`, section 6). If cancelling a condition that is not decided has no effect, 4 of these 5,000 differ (verified).

### 4.9 Compiler churn

The Blood version is pinned by the `toolchain` field of `workspace.blood`. The full suite reruns against each new compiler release before the pin moves. Stored trace hashes are to detect behavioural change between versions (none is stored yet). They see what a trace line holds (section 3.8) and nothing else, for example not the values that a model observes; they are regression evidence only and are never treated as proof of correctness.

## 5. Milestones

| Milestone | Content | Exit criterion |
| --- | --- | --- |
| M0 | Feasibility spike on the open questions | Written answers to every open question in section 6, with compiled examples |
| M1 | Event-scheduling core, naive reference kernel, trace | Invariants of 4.1 that concern the kernel pass; seeded faults in the kernel are caught |
| M2 | Process layer and `Resource` | Lindley and Kiefer-Wolfowitz oracles pass; exact metamorphic relations pass |
| M3 | Remaining resource types, interrupts, condition events, SimPy harness | Differential tests pass on generated scenarios for every construct |
| M4 | Generator, variates, statistics | Reference vectors reproduced; analytical suite passes; coverage test passes |
| M5 | Experiment runner, model checking of protocols, examples (M/M/c, job shop, machine repair), WebAssembly build | All seeded faults caught; examples reproduce published results |

Status on 30 December 2026:

- M0 is complete. Every question it was given has a written answer in section 6, and the experiments behind the answers, with the SimPy checks of sections 3.2 and 3.3, are compiled examples under `spike/` that `spike/run.sh` reproduces.
- M1 is complete and merged into `main`. The kernel invariants of 4.1 pass on random scripts for the calendar and for the reference kernel, the two agree on every script, and the nine seeded kernel faults of 4.8 are caught.
- M2 is complete and merged into `main`. It meets its exit criterion: the Lindley and Kiefer-Wolfowitz oracles pass, and so do the exact metamorphic relations that 4.3 marks as built. It also has `examples/queue`, a package of its own that depends on the library by name, so it checks that the public API is usable from another package. An independent review of the M2 code found that a release granted the next in line one event earlier than SimPy does; that is corrected (section 3.5), a random comparison with SimPy on models with several resources now runs in CI (section 4.4), and the review's mutations of the library that no test noticed (a grant that forgets its resource, an error that names the wrong process, a report with the wrong time, among others) are each caught by a test now. One is not: an uncollected unit that goes back without waking the next in line cannot be observed, because the error ends the run.
- M3: every construct is built: tickets and giving a wait up, interrupts, signals, the end of a process as something to wait for, conditions, `PriorityResource`, `PreemptiveResource`, `Container` and the three stores. The random models of section 4.4 use all of them and agree with SimPy.
- M4, the experiment runner and the examples of M5 are built; [status.md](status.md) says what they contain. `examples/job_shop` is the job shop and the machine repair in one. Model checking of protocols is not built.

The library has 469 tests, the example 4, the differential package 34 and the model of the live lab, which was in `web/lab` then, 12.

## 6. Open questions

Answered by the spike on 30 December 2026, against Blood 0.0.28:

- OPEN-1, on whether a third-party package may provide the task and clock services, and whether the deterministic runner exists and performs acceptably outside the test VM: no. A package may define its own layer for `std.sys.Clock`, and may wrap `std.tasks.Tasks` to override `width`, `carrier_limit`, `cancel` and `is_cancelled`, but the compiler refuses a package that implements `fork`. The deterministic runner gives virtual time only under `blood test --engine vm`, and the VM's budgets are far too small for simulation runs. Section 3.3 has the measurements and the design that follows from them.
- OPEN-2, on whether linear tokens are released when a `race` cancels the branch holding them: the question no longer arises, since the design has no `race`. A unit held in process state cannot be dropped, because the compiler rejects the transition (section 3.5).
- OPEN-4, on what a suspended fiber costs: compiled code has no fibers. A thread-backed process reserves an 8 MiB stack, and at most 253 can exist at once on the test machine. A state-machine process costs its own state; five million existed at once in the prototype.
- OPEN-5, on whether second-class closures constrain callbacks in the event-scheduling layer: yes. Only functions that capture nothing can be stored, and their type cannot declare failures, so the event list stores data and a driver loop dispatches (section 3.3).
- OPEN-6, on whether a simulation library already exists: none in Blood's first-party catalog, which is all that `blood pkg search` covers. Blood has no central registry, so third-party packages cannot be searched this way. The first-party `verify` package has functions named `simulate`, but they run randomized test campaigns, not discrete-event models. The standard library has `std.sim`, whose `std.sim.Env` controls a simulated clock, network and disk with faults drawn from a tape. It serves deterministic simulation testing of I/O code, not discrete-event models (documented).

- OPEN-3, on whether integer-tick time is worth offering beside doubles: yes, by making the kernel generic over its time type. The two types order some models differently, SimPy shows the same difference between its floats and integers, and the generic event list was no slower (section 3.1).
- OPEN-7, on whether random streams and the trace sink are services or fields of the simulation state: fields. A layer has to keep its state behind a shared mutex, which made a draw about nine times as slow (section 3.4).
- OPEN-8, on how a run that stops at a horizon consumes processes still holding units: the process trait has a `close` function that the kernel calls on every process when the model is finished, and the compiler makes it hand back any unit (section 3.5).
- OPEN-9, on how much of the state-machine plumbing can be removed: all of it. `step` takes the state by value and returns the next one, the kernel does the swap, and the speed is unchanged (section 3.5).
- OPEN-10, on how the differential tests reach SimPy: they read traces that the Python harness wrote beforehand and that are committed, on the native test engine (section 4.4).

Open, found while building M2 and M3:

- OPEN-11, on how processes get integer-tick time: the process layer runs on doubles because Blood has no generic traits (section 3.1). The candidates are a second trait for ticks, or waiting until Blood has generic traits.
- OPEN-12, on how processes share typed model data: a value of the model's own type that every process can read would have to be named in the `Process` trait, which again needs generic traits. Numeric series cover inputs and shared numbers for now (section 3.5).
- OPEN-13 (answered in M3: the parameter stays, and a step that names another process than its own is a model error), on who names the process in `sim.hold(pid, ..)` and `sim.request(r, pid)`: the model passes the pid by hand, although the kernel knows which process is running. A wrong pid that does not exist is a model error; a wrong pid that does exist silently wakes another process. The candidates are to drop the parameter and have the kernel fill it in, or to keep it for processes that act on behalf of others. Raised by the review of M2.
- OPEN-14, on what a failed model returns: `Model.finish` fails with the error and the report is lost with it, trace and observations included, and the error does not carry the time at which it happened. A model can read `m.sim.trace` and `m.sim.observations` before finishing, but has to know to. The candidates are an error that carries the report, or a report that carries the error. Raised by the review of M2.
- OPEN-15, on events that fail: SimPy's events and processes can fail, and the failure is raised in whoever waits. simpulse has no counterpart; a value stands for failure (`docs/m3-design.md`, section 6). Raised in M3.
- OPEN-16 (answered on 1 January 2027: `Model.run_until_ended` and `Model.run_until_fired` stop when the process has ended or the signal has been fired and every process that waits for it has been woken; they do not repeat rules 10.1 and 10.2, see section 6 of `docs/m3-design.md`), on `run(until=event)`: `Model.run_until` takes a time. A run that ends when a signal is over or a process has ended would need `Model.run_until_signal` or the like, with the rules of section 10 of `docs/simpy-semantics.md`. Raised in M3.
- OPEN-17 (answered in M3: a ticket can be in any number of conditions, and one that is in a single condition costs nothing extra), on a ticket in two conditions, as in `(a & b) | (a & c)`.
- OPEN-18, on records that are kept: some records are never used again, and a long run that makes many of them grows. The cases are:
  - Answered: the records of processes, ends, signals, conditions, waits, holds and cancelled operations. They are used again when nothing can come of them any more (`docs/m3-design.md`, section 7; the numbers are in `docs/performance.md`). Signal numbers and pids are still given out only once.
  - By design: the last state of every process that has ended stays until `Model.finish`, which has to close it, unless the process type says with `Process.closes_quietly` that nobody can tell.
  - Bounded in practice: 8 bytes for each 256 signals or processes, 8 for the value of each if they differ, and at most two bits for each wait.
  - Answered: cancelled requests behind better ones on a resource with priorities. They are dropped when they are more than those that wait. A million of them took 205 MB and take 1.5 MB now (verified).
  - Answered: requests that a process lost to preemptions before it heard of the grant, and never gave up. The kernel remembers all of them, at a bit or less for each. A million of them took 94 MB (verified); that they add no records now is a growth test.
  - Open: the units and items that came for a process while it was away, and the conditions they are in, stay until the process goes back, cancels the condition or ends (`docs/m3-design.md`, section 2).
  - Bounded: cancelled gets of a filter store go when the line has doubled.

  Raised in M3.
- OPEN-19, on the items of a store: an item is a number and a handle, and a filter is one of four values, because `Sim` is not generic and Blood does not store a predicate with captures. A predicate over several attributes has no counterpart (`docs/m3-design.md`, section 4). Raised in M3.

The conditions under which `match move` copies the buffers of a process state are known (section 3.5). Whether Blood's developers regard the copy as a defect is not: it has not been reported to them. New questions found while building are added here with the next free number.

## 7. Risks

Blood promises no backward compatibility before 1.0, and its ownership checker is documented as still accepting some unsafe programs, so a passing suite is evidence about the library on a given compiler version and nothing wider. The Blood team does not take outside pull requests, which means any limitation found in Blood has to be worked around rather than fixed upstream. The task system was the first such case, and the state-machine design is the workaround. Models written as state machines are harder to read than SimPy's generators; that is the main cost of the workaround and the subject of OPEN-9. Exact agreement with SimPy constrains design choices, most visibly the use of doubles for time and SimPy's tie-breaking rule.

## 8. References

- A. M. Law, *Simulation Modeling and Analysis*.
- J. Banks, J. S. Carson, B. L. Nelson, D. M. Nicol, *Discrete-Event System Simulation*.
- P. L'Ecuyer, R. Simard, E. J. Chen, W. D. Kelton, "An object-oriented random-number package with many long streams and substreams," *Operations Research* 50(6), 2002.
- D. V. Lindley, "The theory of queues with a single server," *Proceedings of the Cambridge Philosophical Society* 48, 1952.
- J. Kiefer, J. Wolfowitz, "On the theory of queues with many servers," *Transactions of the American Mathematical Society* 78, 1955.
- J. P. C. Kleijnen, "Verification and validation of simulation models," *European Journal of Operational Research* 82, 1995.
- S. Segura, G. Fraser, A. B. Sanchez, A. Ruiz-Cortes, "A survey on metamorphic testing," *IEEE Transactions on Software Engineering* 42(9), 2016.
- T. Y. Chen et al., "Metamorphic testing: a review of challenges and opportunities," *ACM Computing Surveys* 51(1), 2018.
- SimPy documentation, "Time and Scheduling," https://simpy.readthedocs.io/en/4.1.2/topical_guides/time_and_scheduling.html
