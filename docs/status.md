# Status and history

What has been built, milestone by milestone, and what has not. The [README](../README.md) says how to use simpulse; its known limits are [there](../README.md#known-limits) too.

The event-scheduling core (milestone M1), the process layer and `Resource` (M2), and the other resource types, interrupts and condition events of SimPy (M3) are built. Random-number streams, variates, statistics and an experiment runner (M4 and the first part of M5) are built too. Blood is pre-alpha (0.0.30), and the spec marks which of its statements about Blood were verified against a compiler and which are still proposals.

- M0, a feasibility spike, is complete. It answered every question it was given; the answers, and the questions opened since, are in [section 6 of the spec](spec.md#6-open-questions). The main result is that processes are written as state machines, because Blood tasks run in virtual time only inside its test VM. The experiments are in [spike/](../spike/README.md).
- M1 is merged into `main`. It has the calendar, a naive reference kernel, the trace and their tests.
- M2 is complete and merged into `main`. It has processes, a first-in-first-out `Resource`, and an example. The waiting times of simulated queues equal the Lindley and Kiefer-Wolfowitz recursions exactly, and the exact metamorphic relations built so far pass.
- M3 is built. The library now has:
  - SimPy's seven resource types: `Resource`, `PriorityResource`, `PreemptiveResource`, `Container`, `Store`, `FilterStore` and `PriorityStore`;
  - giving up a wait, and so customers who renege;
  - interrupts, signals (SimPy's `env.event()`), waiting for a process to end, and the conditions `any_of` and `all_of`.
- M3 is compared with SimPy 4.1.2 in two ways. `differential/run.sh` runs 5,000 random models on both sides, and none differs. `differential/simpy_cases` has 124 small SimPy programs with their recorded logs, which the design follows; SimPy still gives every one of these logs. Two independent reviews of M3 are in [docs/reviews/](reviews/). The defects they found are fixed, except the limits on memory and speed. What remains of the first is under [Known limits](../README.md#known-limits), and the second is the subject of [performance.md](performance.md).
- M4 is merged into `main`. The library now has:
  - the generator MRG32k3a with streams and substreams, so that each source of randomness and each replication has numbers of its own. Its output equals a second implementation in Python, bit for bit;
  - eleven distributions (`Dist`), drawn by inversion and checked against quantiles computed to 40 digits;
  - the collectors `Tally`, `TimeWeighted` and `Counter`, and confidence intervals from Student's t (`Estimate`, `compare_paired`).
- The first part of M5 is merged into `main`: experiments. An `Experiment` runs a model several times, in turn or on worker tasks, and gives an interval for each measure. The results are the same, bit for bit, for any number of workers. [docs/experiments.md](experiments.md) is the guide, and [examples/mmc/](../examples/mmc/) the example.
- The three examples of M5 are built. [examples/mmc/](../examples/mmc/) is the queue with several servers. [examples/job_shop/](../examples/job_shop/) is the job shop and the machine repair in one: mills that break down, rush jobs, and what a fourth mill buys. It is compared with Erlang C, with Cobham's formula for priorities, with the Pollaczek-Khinchine formula for a machine that breaks down, and with a second program in plain Python.
- [examples/flow_line/](../examples/flow_line/) came out of a second test with a user who had only the public material: two machines in series, a small rack that blocks the first, a shared setter, service after every 25 parts, and rework. It is compared with shops worked out by hand, with Erlang C and Jackson's theorem, with the exact Markov chain of a line that blocks, and with a second program in plain Python.
- What the comparison with SimPy leaves out, found by an audit on 1 January 2027:
  - The logs hold what processes do and what wakes them. Events that wake nobody, the clock at the end and the number of processes left waiting are not compared; unit tests cover them.
  - The random models use small whole numbers for times, amounts, keys and priorities, so they say nothing about rounding. The 5,000 models of `differential/model.py` create all their processes before the run; the long models of `churn.sh` create them during it.
  - Where a simpulse process waits for two things without a condition, or gives a wait up, SimPy has nothing of the kind, and its side uses a small event class and a helper of the test (`First` in `differential/model.py`, `withdraw` in `differential/trees.py`).
  - A model error is never compared: the run on the simpulse side ends with it.
  - The 124 cases are run in SimPy only. The unit tests that repeat them were written by hand and name their case.
- Model checking of protocols, the rest of M5, is not built.
- Since version 0.1.0, on `main` and in no release yet: a run that stops when a process has ended or a signal has been fired (`Model.run_until_ended`, `Model.run_until_fired`); numbers that all processes can change (`Sim.set_series_value`); items that are in a store before the run (`Sim.stock`); `Sim.capacity`, `Sim.store_capacity` and `Sim.container_capacity`. The files of the library are in `src/`.
- The simulated queues of M4 and M5 are compared with queueing theory (Erlang C) at a confidence level of 0.999999, and a coverage test counts how often a 95 percent interval holds the true mean. `verification/stats/faults.py` plants mistakes in the statistics and the experiments and requires a test to notice each one.

## Milestones

| Milestone | Content |
| --- | --- |
| M0 | Feasibility spike on the open questions (done) |
| M1 | Event-scheduling core, naive reference kernel, trace (done) |
| M2 | Process layer and `Resource` (complete) |
| M3 | Remaining resource types, interrupts, condition events, SimPy harness (built) |
| M4 | Generator, variates, statistics (done) |
| M5 | Experiment runner (done), examples (done), WebAssembly build (done); model checking of protocols (not started) |

Exit criteria for each are in [section 5 of the spec](spec.md#5-milestones).
