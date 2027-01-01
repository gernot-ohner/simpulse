# Do later

Ideas that were looked at and set aside. Each entry says what is known, so that nobody has to find it out again.

## Calling simpulse from Rust

Set aside on 31 December 2026. simpulse stays a Blood library; this entry is about Rust programs that use it, not about a port.

**It works.** Blood builds a library with a C interface (`blood build --emit cdylib` or `--emit staticlib`, with `--emit-header` and functions marked `@export`), and Rust calls a C interface through `extern "C"`. A test program in Rust kept its event list in `Calendar<f64>`:

- Three events came back in time order, the urgent one first on a tie.
- A refused delay came back as a value. A trap inside Blood returned 0 and set `blood_last_trap_code()`, and the Rust program went on.
- Linked as a shared library it ran. Linked as a static library it gave one program of 697 KB that needs nothing of Blood at run time.

**What a call costs** (Apple M1 Pro, Blood 0.0.28, Rust 1.72, two million events):

| Where the work is done | Time per event |
| --- | --- |
| Rust calls Blood twice for each event (schedule, step) | 120 to 170 ns |
| The same work inside Blood, entered once | 7.6 ns |
| Rust's own `BinaryHeap`, for scale | 5.6 ns |

Most of the cost of a call is borrowing the calendar from its box (`std.hot.try_with_box_mut`), about 54 ns. So a wrapper must enter Blood once for a run, not once for an event.

**The design that follows.** The Rust side describes a model as data (sources, queues, servers, routing, distributions, replications), one call runs it in Blood, and the results come back as numbers. The same layer would serve a Python package. Models that need code of their own are written in Blood.

**Not solved**

- Only macOS was tried. Blood has toolchains for Linux on x86-64 and arm64; Windows is marked experimental. A library built here asks for macOS 15.
- A crate would have to carry a built library for each platform, or ask for the Blood toolchain to build.
- Blood cannot call back into the host while it holds the calendar, so processes written as Rust closures pay for a call at each step.
- Blood could not link against a host's own C interface (Python's, in the test); a small C layer or function pointers would be needed.

The same measurements from Python, with a prototype of a SimPy-compatible layer, gave 4 to 11 times SimPy's speed, against about 40 times for a model that runs wholly in Blood.

## What a first user missed

Set aside on 31 December 2026. A coding agent that had only the README, the guides and the printed signatures built a machine shop with rush jobs and breakdowns. It succeeded, and each entry here is something it had to work out or work around. All of them change the public API, which is why none is done; the guides describe the way around.

**A lognormal distribution from the mean and the deviation of the times.** `Dist.lognormal(log_mean, log_deviation)` takes the parameters of the logarithm, as Python does. A customer says "two hours, give or take one and a half". Numbers given to the wrong parameters are not refused: 2 and 1.5 are valid and give a mean of 23 hours. Add `Dist.lognormal_from_mean(mean, deviation)`, which refuses a mean that is not positive. `examples/job_shop/shop.blood` has the three lines. The same wish holds for the gamma and Weibull distributions; for the gamma the conversion is shape = (mean / deviation)², scale = deviation² / mean, and for the Weibull it needs a search.

**A time that never comes.** `Dist.constant(1.0e12)` works for a machine without breakdowns, but it is a trick, and it stops working if somebody adds it to a clock and runs long enough. Add `Dist.never()`. A draw would be infinity, so `sim.hold` would have to accept infinity from it, or the model compare with it before holding, as the job shop does. The first changes what `ModelError.BadDelay` catches today. That has to be decided first.

**Percentiles.** "How often does a job wait more than a day?" and "what do 95 percent of the jobs wait at most?" are the first questions after the mean. `Tally` keeps sums and not values, so it can answer neither. The first has a way around: observe 1.0 or 0.0 for each job, whose mean is the share (`examples/job_shop` does this for a shift of 8 hours). For the second, `Report.observations` has all values, and a model can sort them itself. Add `Report.quantile(key, warm_up, p)` on the observations, and a share above a limit beside it. Not on `Tally`: it would have to keep every value. An interval for a quantile comes from replications, like any other measure.

**A model error that says what it is.** An error that leaves `main` prints `blood failure: simpulse.ModelError`, without the variant or the process. This is how Blood 0.0.28 prints every failure, so the library cannot change it; the README's first model catches the error and prints it. What the library could add is a sentence for each error, such as "process 1 asked for a hold of a negative or infinite time at 12.5". That needs the time in the error, which it does not have, and so a change of `ModelError`. Worth asking the Blood project too whether a failure in `main` could be shown with its value.

**Fewer names in the list of signatures.** `blood map --sig 'simpulse.*'` prints what is public, and an agent reads all of it. Some of it is of no use to a model: `AskKind`, `Fate` and `GroupState` are parts of `Sim`, `PyHeap` is the heap of the priority store, and `Reference` is the naive event list of the tests. Make them `priv`, and move `Reference` to a test file, if Blood allows private types in the fields of a public `Sim`; that was not tried. No other package of the workspace uses any of the five. The other way is a namespace of their own for the internals.

## What a second user missed

Set aside on 31 December 2026. Another agent, again with the public material alone, built a production line: two lathes, a rack that blocks them when it is full, a grinder that is serviced after every 25 parts, one setter for everything, and rework. `examples/flow_line` came out of it. As above, each entry would change the public API or what the library prints, and the guides describe the way around.

**A zero that says what it is.** `Results.table()` shows two digits of the half-width, and four decimals if the half-width is 0. A share that is 0 in every replication is printed as `0.0000`, with the interval `0.0000 to 0.0000`. So is a share of 0.00004 that is the same in every replication. The reader cannot tell "never happened" from "almost never", or from a key that nobody observes. The way around is to look at `results.records`, or to give the count as a measure of its own. The table could print a mean with a half-width of 0 in full, and say `the same in all 30 replications` in place of the interval. That tells the first two apart. For the third, `Replication.mean` returns NaN if a key was never observed, but `time_mean` and a model's own share do not.

**Priority among puts that wait.** Puts into a full store enter in the order of the calls, so rework cannot go ahead of machines that are blocked. SimPy does the same: `put_queue` is a plain list in all of its stores, also in `PriorityStore`, where a better item does not overtake a put that waits (rule 9.4 of [simpy-semantics.md](simpy-semantics.md)). A SimPy user can get it with a subclass of `Store` that has `PutQueue = SortedQueue` and a put event with a `key`; tried with SimPy 4.1.2, it works. simpulse has no subclasses. The way around is to make the places a priority resource, which `examples/flow_line` does; the parts are then no longer in a store, and the next machine cannot take them with `sim.get`. A `put_with(store, item, pid, priority)` would be the counterpart of `request_with`. The comparison with SimPy would need the subclass on the other side.

**The mean of a distribution.** To compute the load of a machine one needs the mean of its times, and `Dist` does not give it back. `examples/flow_line` carries a struct `Time { mean, dist }` for that reason, and nothing checks that the two agree. Add `Dist.mean()`. Each of the kinds has a formula or a sum over its values; the Weibull needs the gamma function.

**Levels from changes.** A process that notes +1 when something begins and -1 when it ends needs to know nothing of the others. `Report.time_weighted` wants the level itself, so such a model adds up its own integral ([experiments.md](experiments.md#how-long-a-machine-stands-still) has the six lines). Add `Report.time_weighted_changes(key, initial, warm_up)`, or a counter that `Sim` keeps, `sim.change(key, 1.0)`, which observes the new level.

**A mean over a window.** `Report.tally(key, warm_up)` counts from a time to the end of the run. Whoever wants to see week by week whether a queue grows has to go through `Report.observations`, as `run_weeks` in `examples/flow_line` does. Add an end: `tally_between(key, from, to)`.

**A store that is not empty at the start.** SimPy users write `store.items.append(x)` before the run. Here a process has to put the item, so a machine that is a store with one item needs a process for its first step. Add `sim.stock(store, item)`, for use before the run.
