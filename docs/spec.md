# Discrete-event simulation library for Blood: specification

Draft 0.3, 30 December 2026. Package name: `simpulse`.

Blood is at 0.0.28 and pre-alpha. Statements about Blood marked "verified" were checked on 30 December 2026 by compiling and running small experiments against the 0.0.28 compiler; statements marked "documented" were read in Blood's own guide and not exercised. Every other Blood identifier in this document that is not quoted from Blood's own material is a proposal. The feasibility spike (milestone M0) settled the questions that earlier drafts marked OPEN; section 6 lists the answers.

Draft 0.2 differs from draft 0.1 in one large way. Draft 0.1 assumed that a process could be a Blood task running in virtual time. The spike showed that this works only inside Blood's test VM (OPEN-1 in section 6), so a process is now an explicit state machine (section 3.3).

Draft 0.3 records the answers to the last five open questions. Time is generic with doubles and integer ticks (3.1), random streams and the trace sink are fields of the simulation state (3.4), the process trait gained `close` and a simpler `step` (3.5), and the differential tests read committed SimPy traces (4.4).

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

The kernel is generic over its time type. Two are provided: an IEEE double, as in SimPy, so that traces can be compared bit for bit, and a signed 64-bit count of ticks. Delays must be finite and non-negative; anything else is a model error reported at the call site. Test generators draw durations as integers stored in doubles, which keeps every sum exact below 2^53 and removes floating-point noise from the exact oracles.

The two types can order the same model differently. Ten holds of 0.1 end at 0.9999999999999999 in doubles, before a single hold of 1.0; in ticks the two end at the same instant and the tie-break decides. SimPy accepts integers as well as floats and gives the same two answers (verified). A generic event list ran as fast with ticks as with doubles, so offering both costs a trait with three functions and no speed (verified). This settles OPEN-3.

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

The experiments are in the repository under `spike/`, and `spike/run.sh` reproduces them.

The cost is readability. A SimPy process reads from top to bottom, while the same process as a state machine is a `match` on its state. Two things could bring straight-line process code back, and both are deferred:

- A thread-backed adapter, in which a process is a `std.tasks.PoolTasks` task that blocks between holds and sits behind the same `Process` trait. Measured on the same machine, it allows at most 253 processes at once and executes between 150,000 and 200,000 holds a second. Each task reserves an 8 MiB stack, and blocked tasks do not resume on WebAssembly (both documented), so the adapter would not be available there.
- Native fibers in a future Blood release.

### 3.4 Services

Model code declares what it needs and never reaches for globals.

The simulation state itself (the clock, the event list and the resources) is passed to model code as an explicit `mut` parameter, as in the prototype. Draft 0.1 proposed a simulation service instead. The one stateful layer inspected in Blood's standard library, its test clock, keeps its state behind a shared mutex. If that is the only way for a layer to hold mutable state, a simulation service would put a lock on every scheduling call.

That is the only way: a layer may not hold a `mut` borrow (documented), and a layer written for the spike had to keep its state behind a shared mutex to compile. A random stream held that way took about 9 ns a draw against 1 ns for the same generator in a field of the simulation state (verified). The named random streams and the trace sink are therefore fields of the simulation state. This settles OPEN-7.

Services remain the right tool for what is called rarely and where a model should not care who is on the other end. The candidate is a wall-clock driver for emulation against live equipment, which paces the event loop without any change to model code. A package may define its own layer for `std.sys.Clock` (verified).

### 3.5 Resources

| Construct | Behaviour |
| --- | --- |
| `Resource(capacity)` | Units seized and released; FIFO queue |
| `PriorityResource` | Queue ordered by priority, then arrival |
| `PreemptiveResource` | A higher-priority request interrupts the current holder |
| `Container` | A continuous or discrete level with put and get of amounts |
| `Store`, `FilterStore`, `PriorityStore` | Queues of items with optional predicates or ordering |

Seizing a unit yields a linear token that must be released exactly once. The token is stored in the state of the process that holds it. A transition that leaves the holding state without releasing the unit, as a process might when it balks, reneges or is interrupted, is rejected by the compiler (verified: `linear_not_consumed`).

A request that cannot be met at once queues the process and yields no token; the process collects its token when the resource wakes it. Every state that holds a unit names the token, so the code that handles an interrupt in that state has to say what happens to it. OPEN-2 asked what happens to a token held by the losing branch of a `race`. The design no longer uses `race`, and the rule above covers the cases that question was about.

A run that stops at a time horizon leaves processes in the middle of their work, some of them holding units. Process state is linear, so the run ends by consuming every process: the process trait has a second function, `close`, which a model writes for its process type and which the kernel calls on each process still alive. `close` receives the resources, and a state that holds a unit has to hand it back there, because the compiler accepts nothing else. In the prototype, a queue stopped in the middle of its run had every unit back after closing, for eight seeds, and the customers already served had the waiting times of the full run (verified). This settles OPEN-8. A run reports how many processes it closed and how many units they held.

An illustrative process, a customer of a single-server queue. It is adapted from the prototype that compiled and ran; the `simpulse` names are proposals:

```
pub linear enum Customer {
    Arriving { service: f64 },
    Queued { arrived: f64, service: f64 },
    Serving { wait: f64, unit: simpulse.Unit },
    Done { wait: f64 },
}

impl simpulse.Process for Customer {
    fn step(move c: Customer, pid: u64, mut sim: simpulse.Sim, mut server: simpulse.Resource) -> Customer {
        match move c {
            .Arriving { service } => match server.seize(pid) {
                .Some(unit) => {
                    sim.hold(pid, service)
                    Customer.Serving { wait: 0.0, unit }
                }
                .None => Customer.Queued { arrived: sim.now, service }
            },
            .Queued { arrived, service } => {
                let unit = server.collect()
                sim.hold(pid, service)
                Customer.Serving { wait: sim.now - arrived, unit }
            }
            .Serving { wait, unit } => {
                server.release(move unit, mut sim)
                Customer.Done { wait }
            }
            .Done { wait } => Customer.Done { wait }
        }
    }

    fn close(move c: Customer, mut server: simpulse.Resource) {
        match move c {
            .Serving { wait, unit } => server.reclaim(move unit),
            .Arriving { .. } => {}
            .Queued { .. } => {}
            .Done { .. } => {}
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

Every executed event can be written to a trace sink as (time, priority, sequence, kind, process, resource, detail). The trace has a canonical text form. All exact oracles compare traces or quantities derived from them.

## 4. Verification plan

### 4.1 Invariants checked by property tests

Blood's test runner generates random inputs from a seed and shrinks failures to minimal cases (documented), so each of the following is stated once and exercised over generated models (random numbers of sources, resources, capacities, routings, and integer-valued durations). The library uses no tasks or fibers in its kernel, so these tests run on both of Blood's test engines, native and VM.

- The clock never decreases, and no event executes before its scheduled time.
- Each executed event is the first, by (time, priority, sequence), of the events pending when it executes. The executed events of a whole run are sorted by time but not by the full key: an urgent event scheduled for the current time runs after a normal event that has already run at that time.
- Units in use never exceed capacity, and container levels stay within bounds.
- Every seize is matched by exactly one release by the end of a run that drains.
- Arrivals equal departures plus entities in the system, at every event.
- A FIFO resource serves requests in arrival order; a priority resource never serves a lower priority while a higher one waits.
- The time-weighted integral of units in use equals the sum of completed holding times plus the elapsed part of holds in progress.
- The time-weighted mean number in system equals the arrival rate times the mean time in system when both are computed over the same finite window with the standard boundary correction.
- The same seed yields a byte-identical trace, on every run, with any number of worker threads.
- A cancelled event never executes, and cancelling it changes nothing else.
- The production event list and the naive reference kernel produce identical traces for any sequence of schedule, cancel and step operations.

### 4.2 Exact oracles from queueing recursions

For generated arrival and service sequences, the simulated waiting time of every customer in a single-server FIFO model must equal the Lindley recursion, and in a c-server FCFS model must equal the Kiefer-Wolfowitz recursion. With integer-valued durations the comparison is equality, not tolerance.

### 4.3 Metamorphic relations

Metamorphic testing fits simulation well, because for most models the correct output is unknown while the relation between two runs is known.

| Transformation of the model or input | Required relation between the two traces | Kind |
| --- | --- | --- |
| Multiply every duration by a power of two | Every timestamp is multiplied by the same factor; order and counts unchanged | Exact |
| Add a constant to every external arrival time | Every timestamp shifts by that constant | Exact |
| Replace a hold of a + b by a hold of a followed by a hold of b | Observable events are unchanged | Exact |
| Permute entity identifiers | Traces are equal up to the same permutation | Exact |
| Add a resource nobody requests, or a source with no arrivals | Trace unchanged | Exact |
| Extend the run horizon from T to a later T' | The first trace is a prefix of the second | Exact |
| Change the seed of one stream | Variates drawn from every other stream are bitwise unchanged | Exact |
| Change the number of worker threads or the order of replications | Results bitwise unchanged | Exact |
| In a G/G/c FCFS queue with service times attached to customers, add a server | No customer's waiting time increases | Exact, inequality |
| In the same queue, lengthen one service time | No customer's departure time decreases | Exact, inequality |
| Replace two Poisson sources of rates a and b by one of rate a + b | Output measures agree in distribution | Statistical |
| Set all variability to zero with utilization below one | All waiting times are zero | Exact |

The two monotonicity relations hold for FCFS queues without priorities, preemption or routing. They must not be asserted for general networks, where adding capacity can lengthen completion times (the scheduling anomalies known from Graham's work).

### 4.4 Differential testing against SimPy

A scenario is described in a small JSON format: sources, resources and stores with their disciplines, the routing of each entity class, interrupt and reneging rules, and one variate tape per stream. A Python harness builds the equivalent SimPy model, and both sides emit canonical traces.

Scenarios are generated randomly and shrunk on failure. Comparison is exact on times and on each entity's own event sequence. The relative order of simultaneous events belonging to different entities is compared only where SimPy's ordering rule determines it; elsewhere the two traces are normalized before comparison. Establishing that boundary precisely is part of milestone M3.

The `compare` function of Blood's `verify` package shrinks differential failures (documented) and is the intended driver.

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

### 4.9 Compiler churn

The Blood version is pinned by the `toolchain` field of `workspace.blood`. The full suite reruns against each new compiler release before the pin moves. Stored trace hashes detect behavioural change between versions; they are regression evidence only and are never treated as proof of correctness.

## 5. Milestones

| Milestone | Content | Exit criterion |
| --- | --- | --- |
| M0 | Feasibility spike on the open questions | Written answers to every open question in section 6, with compiled examples |
| M1 | Event-scheduling core, naive reference kernel, trace | Invariants of 4.1 that concern the kernel pass; seeded faults in the kernel are caught |
| M2 | Process layer and `Resource` | Lindley and Kiefer-Wolfowitz oracles pass; exact metamorphic relations pass |
| M3 | Remaining resource types, interrupts, condition events, SimPy harness | Differential tests pass on generated scenarios for every construct |
| M4 | Generator, variates, statistics | Reference vectors reproduced; analytical suite passes; coverage test passes |
| M5 | Experiment runner, model checking of protocols, examples (M/M/c, job shop, machine repair), WebAssembly build | All seeded faults caught; examples reproduce published results |

Status on 30 December 2026: M0 is complete. Every open question in section 6 has a written answer, and the experiments behind the answers, with the SimPy checks of sections 3.2 and 3.3, are compiled examples under `spike/` that `spike/run.sh` reproduces. M1 is built on the branch `m1-event-core` and meets its exit criterion: the kernel invariants of 4.1 pass on random scripts for the calendar and for the reference kernel, the two agree on every script, and the nine seeded faults of 4.8 are caught. The branch is not merged. Milestones M2 to M5 have not been started.

## 6. Open questions

Answered by the spike on 30 December 2026, against Blood 0.0.28:

- OPEN-1, on whether a third-party package may provide the task and clock services, and whether the deterministic runner exists and performs acceptably outside the test VM: no. A package may define its own layer for `std.sys.Clock`, and may wrap `std.tasks.Tasks` to override `width`, `carrier_limit`, `cancel` and `is_cancelled`, but the compiler refuses a package that implements `fork`. The deterministic runner gives virtual time only under `blood test --engine vm`, and the VM's budgets are far too small for simulation runs. Section 3.3 has the measurements and the design that follows from them.
- OPEN-2, on whether linear tokens are released when a `race` cancels the branch holding them: the question no longer arises, since the design has no `race`. A unit held in process state cannot be dropped, because the compiler rejects the transition (section 3.5).
- OPEN-4, on what a suspended fiber costs: compiled code has no fibers. A thread-backed process reserves an 8 MiB stack, and at most 253 can exist at once on the test machine. A state-machine process costs its own state; five million existed at once in the prototype.
- OPEN-5, on whether second-class closures constrain callbacks in the event-scheduling layer: yes. Only functions that capture nothing can be stored, and their type cannot declare failures, so the event list stores data and a driver loop dispatches (section 3.3).
- OPEN-6, on whether a simulation library already exists: none in Blood's first-party catalog, which is all that `blood pkg search` covers. Blood has no central registry, so third-party packages cannot be searched this way. The first-party `verify` package has functions named `simulate`, but they run randomized test campaigns, not discrete-event models.

- OPEN-3, on whether integer-tick time is worth offering beside doubles: yes, by making the kernel generic over its time type. The two types order some models differently, SimPy shows the same difference between its floats and integers, and the generic event list was no slower (section 3.1).
- OPEN-7, on whether random streams and the trace sink are services or fields of the simulation state: fields. A layer has to keep its state behind a shared mutex, which made a draw about nine times as slow (section 3.4).
- OPEN-8, on how a run that stops at a horizon consumes processes still holding units: the process trait has a `close` function that the kernel calls on every process still alive, and the compiler makes it hand back any unit (section 3.5).
- OPEN-9, on how much of the state-machine plumbing can be removed: all of it. `step` takes the state by value and returns the next one, the kernel does the swap, and the speed is unchanged (section 3.5).
- OPEN-10, on how the differential tests reach SimPy: they read traces that the Python harness wrote beforehand and that are committed, on the native test engine (section 4.4).

No question is open. New ones found while building are added here with the next free number.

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
