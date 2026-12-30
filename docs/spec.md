# Discrete-event simulation library for Blood: specification

Draft 0.1, 30 December 2026. Working package name: `simpulse`.

Blood is at 0.0.27 and pre-alpha. Every Blood identifier in this document that is not quoted from Blood's own material is a proposal, and no code here has been compiled. Items marked OPEN have to be settled by a feasibility spike (milestone M0) before anything else is built.

## 1. Purpose

The library provides process-interaction discrete-event simulation in Blood, with feature parity against the core of SimPy 4.1. Its distinguishing property is meant to be evidence of correctness: every kernel and resource behaviour is checked against an independent oracle, and the checks ship with the library.

Out of scope for the first release are animation and graphical model building, continuous and hybrid simulation, agent-based modelling, parallel and distributed simulation of a single replication, and simulation optimization. Independent replications run in parallel from the start, since that needs no synchronization.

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

Simulation time is an IEEE double, as in SimPy, so that traces can be compared bit for bit. Delays must be finite and non-negative; anything else is a model error reported at the call site. Test generators draw durations as integers stored in doubles, which keeps every sum exact below 2^53 and removes floating-point noise from the exact oracles.

OPEN-3: whether to offer an integer-tick time type as a compile-time alternative.

### 3.2 Event order

Executed events follow a total order on the key (time, priority, sequence). Priority has two levels, urgent (0) and normal (1). Sequence is a counter incremented at scheduling time. This is SimPy's rule, adopted so that the two implementations are comparable and so that simultaneous events have a documented, reproducible order.

### 3.3 Kernel in two layers

The lower layer is an event-scheduling core with no dependence on Blood's task system: a binary-heap future event list with `schedule`, `cancel` (lazy deletion), `step`, `peek`, and `run_until` a time or an event. It is small enough to verify exhaustively and it serves high-volume models that cannot afford a fiber per entity.

The upper layer gives the process view. A process is a Blood task; it can hold for a delay, wait for an event, wait for all or any of several events, and be interrupted.

OPEN-1: Blood's documented test runner (`std.tasks.Tasks.Deterministic`) orders sleeping tasks without waiting on the wall clock. If a third-party package may supply its own providers for the task and clock services, the process layer becomes a virtual-time provider, and models use the standard `sleep`, `race`, `all` and `with_timeout` directly. If not, the process layer exposes its own `hold` and combinators over the lower layer. The spike must also establish whether the deterministic runner exists outside the test VM and how it performs in a compiled binary.

### 3.4 Services

Model code declares what it needs and never reaches for globals. The proposed services are a simulation service (current time, scheduling, process control), named random streams, and a trace sink. The simulated provider advances virtual time. A wall-clock provider for emulation against live equipment is a later addition that requires no change to model code.

### 3.5 Resources

| Construct | Behaviour |
| --- | --- |
| `Resource(capacity)` | Units seized and released; FIFO queue |
| `PriorityResource` | Queue ordered by priority, then arrival |
| `PreemptiveResource` | A higher-priority request interrupts the current holder |
| `Container` | A continuous or discrete level with put and get of amounts |
| `Store`, `FilterStore`, `PriorityStore` | Queues of items with optional predicates or ordering |

Seizing a unit returns a linear token that must be released exactly once, so a process that balks, reneges or fails while holding a unit is rejected by the compiler.

OPEN-2: how linear tokens behave when the losing branch of a `race` is cancelled. The release has to run on cancellation, presumably through `defer`.

An illustrative process, in unverified syntax:

```
fn customer(server: simpulse.Resource, service: simpulse.Dist) -> ()
    needs { simpulse.Sim, simpulse.Rng }
    fails { simpulse.Interrupted }
{
    let arrived = simpulse.now()
    let unit = server.seize()?
    defer server.release(move unit)
    simpulse.record("wait", simpulse.now() - arrived)
    simpulse.hold(service.sample())?
}
```

### 3.6 Randomness

The generator is MRG32k3a with streams and substreams, the standard in the simulation literature. It has published reference outputs and exact jump-ahead, which makes it verifiable and gives each source of randomness in a model its own independent stream. Each replication advances every stream to its next substream.

Variates are generated by inversion wherever a usable inverse exists, because inversion consumes exactly one uniform per variate and is monotone, which keeps streams synchronized under common random numbers and antithetic variates. The first release covers deterministic, uniform, exponential, triangular, Erlang and gamma, Weibull, lognormal, normal, and empirical discrete and continuous distributions.

A stream can also be backed by a tape, a pre-generated sequence of variates read in order. Tapes are how the differential tests give SimPy and this library identical inputs.

### 3.7 Statistics and experiments

Collectors are a tally for observation-based measures, a time-weighted collector for time-persistent measures, and counters. The experiment runner executes independent replications in parallel, applies warm-up truncation, and reports means with confidence intervals across replications. Batch means for single long runs is deferred.

### 3.8 Trace

Every executed event can be written to a trace sink as (time, priority, sequence, kind, process, resource, detail). The trace has a canonical text form. All exact oracles compare traces or quantities derived from them.

## 4. Verification plan

### 4.1 Invariants checked by property tests

Blood's test runner generates random inputs from a seed and shrinks failures to minimal cases, so each of the following is stated once and exercised over generated models (random numbers of sources, resources, capacities, routings, and integer-valued durations).

- The clock never decreases, and no event executes before its scheduled time.
- Executed events are sorted by (time, priority, sequence).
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

### 4.5 Statistical tests against queueing theory

Statistical tests fail by chance unless designed not to. The continuous-integration suite therefore uses fixed seeds, which makes it deterministic, with acceptance bands computed from the analytical value and a confidence level of 1 - 10^-6. A separate scheduled job runs many fresh seeds and applies a sequential test with an explicit budget for false alarms across the whole suite.

Initial-condition bias is handled by warm-up truncation, moderate utilizations (0.5 to 0.8) and long runs. One test checks the output analysis itself: over a thousand replications of an M/M/1 model, the nominal 95 percent confidence intervals must cover the analytical mean at a rate consistent with 95 percent.

### 4.6 Random numbers and variates

The generator must reproduce the published MRG32k3a outputs and stream and substream starting states. Each inversion routine is compared at fixed uniforms against values computed to high precision, within a stated number of units in the last place. Goodness-of-fit tests (Kolmogorov-Smirnov, Anderson-Darling, chi-square for discrete cases) and moment checks run in the scheduled job at very small significance levels.

### 4.7 Model checking

Blood's `verify` package explores every reachable state of a finite model. It is applied to the resource protocols in small configurations, up to three processes and two units, over all orderings of simultaneous events. The properties are that no request is lost or granted twice, that capacity is never exceeded, that FIFO order is respected, that preemption and interruption leave no orphaned hold, and that a cancelled branch always returns its token.

### 4.8 Checking the tests

A suite that cannot detect bugs proves nothing, so a fixed set of deliberate faults is maintained, and each must be caught: a tie broken by last-in-first-out order, a release skipped on cancellation, a grant issued at capacity plus one, a time-weighted integral using the wrong interval endpoint, a stream that shares state with another, and an off-by-one in the warm-up cut.

### 4.9 Compiler churn

The Blood version is pinned. The full suite reruns against each new compiler release before the pin moves. Stored trace hashes detect behavioural change between versions; they are regression evidence only and are never treated as proof of correctness.

## 5. Milestones

| Milestone | Content | Exit criterion |
| --- | --- | --- |
| M0 | Feasibility spike on the open questions | Written answers to every open question in section 6, with compiled examples |
| M1 | Event-scheduling core, naive reference kernel, trace | Invariants of 4.1 that concern the kernel pass; seeded faults in the kernel are caught |
| M2 | Process layer and `Resource` | Lindley and Kiefer-Wolfowitz oracles pass; exact metamorphic relations pass |
| M3 | Remaining resource types, interrupts, condition events, SimPy harness | Differential tests pass on generated scenarios for every construct |
| M4 | Generator, variates, statistics | Reference vectors reproduced; analytical suite passes; coverage test passes |
| M5 | Experiment runner, model checking of protocols, examples (M/M/c, job shop, machine repair), WebAssembly build | All seeded faults caught; examples reproduce published results |

## 6. Open questions

- OPEN-1: May a third-party package provide the task and clock services, and does the deterministic runner exist and perform acceptably outside the test VM?
- OPEN-2: Do linear tokens get released when a `race` cancels the branch holding them?
- OPEN-3: Is an integer-tick time type worth offering alongside doubles?
- OPEN-4: What does a suspended fiber cost in memory, and how many can exist at once?
- OPEN-5: Closures in Blood are second-class and cannot declare their own failures. Does that constrain callbacks in the event-scheduling layer?
- OPEN-6: Does a simulation library already exist in the Blood ecosystem? None turned up in searches on 30 December 2026, but the search was not exhaustive and the ecosystem changes daily. `blood pkg search` should be checked first.

## 7. Risks

Blood promises no backward compatibility before 1.0, and its ownership checker is documented as still accepting some unsafe programs, so a passing suite is evidence about the library on a given compiler version and nothing wider. The Blood team does not take outside pull requests, which means any limitation found in the task system has to be worked around rather than fixed upstream. Exact agreement with SimPy constrains design choices, most visibly the use of doubles for time and SimPy's tie-breaking rule.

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
