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
