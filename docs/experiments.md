# Experiments

One run of a random model is one random number. An experiment runs the model several times with independent random numbers and gives a confidence interval for each output measure.

The example of this page is in `examples/mmc`: a walk-in clinic with two doctors, 1.5 patients an hour and consultations of one hour on average, both times exponential. This is the M/M/2 queue, so theory says what has to come out.

## Write one

**1. The model** is an ordinary `Process` (`examples/mmc/clinic.blood`). It draws from streams, one for each source of randomness, and notes what is to be measured with `sim.observe`: a wait when it is over, a level each time it may have changed.

**2. The measures** are a struct of your own that lists its numbers with their names:

```blood
@derive(Copy, Eq, Show)
pub struct Day {
    pub wait: f64,
    pub waiting: f64,
    pub busy: f64,
}

impl simpulse.Measures for Day {
    fn list(d: Day) -> Vec<simpulse.Measure> {
        [
            simpulse.Measure { name: "mean wait", value: d.wait },
            simpulse.Measure { name: "patients waiting", value: d.waiting },
            simpulse.Measure { name: "doctors busy", value: d.busy },
        ]
    }
}
```

**3. One replication** is a function that builds the model, runs it and returns the measures. All it knows of the experiment is in the `Replication`:

```blood
pub fn one_day(c: Clinic, r: simpulse.Replication) -> Day fails { simpulse.ModelError } {
    let m = simpulse.Model.new<Actor>()
    let doctors = m.sim.add_resource(c.doctors)
    m.spawn(Actor.Source { left: c.patients, arrivals: r.stream(0), services: r.stream(1), gap: c.gap.clone(), service: c.service.clone(), doctors })
    r.run(mut m)
    let report = simpulse.Model.finish(move m)?
    Day { wait: r.mean(report, WAIT), waiting: r.time_mean(report, WAITING, 0.0), busy: r.time_mean(report, BUSY, 0.0) }
}
```

- `r.stream(n)` is stream `n` of the experiment, at the numbers that belong to this replication. Give each source of randomness its own `n`.
- `r.run(mut m)` runs up to the stop time.
- `r.mean` averages what was noted (one number for each patient) and `r.time_mean` averages a level over time. Both leave out the warm-up. The last argument of `r.time_mean` is the level at time 0.

**4. The experiment** says how often, how long and with which seed:

```blood
let experiment = simpulse.Experiment { replications: 30, warm_up: 200.0, stop_time: 5200.0, seed: simpulse.RngState.default() }
let results = provide { std.tasks.PoolTasks } {
    experiment.run_parallel(std.tasks.Tasks.width()) { r => try one_day(clinic, r) }?
}
std.sys.Stdio.write_out(results.table())?
```

`blood run mmc.main` prints:

```
measure             mean  half-width  interval at level 0.95
mean wait          1.310       0.065  1.245 to 1.375
patients waiting    1.97        0.10  1.87 to 2.07
doctors busy      1.5037      0.0087  1.4950 to 1.5124
```

In theory the mean wait is 9/7 = 1.286, the mean number of patients waiting 27/14 = 1.929, and 1.5 doctors are busy.

Leave `warm_up` out and nothing is cut. Leave `stop_time` out for a model that comes to an end by itself. The confidence level is 0.95 unless `level` says otherwise.

## Use the results

- `results.records[i]` is what replication `i` returned.
- `results.estimate("mean wait")?` is the `Estimate`: mean, half-width, `low()`, `high()`, `contains(x)`, and `replications_to_reach(half_width)`.
- A measure that is NaN in some replication, for example the mean wait of nobody, has no estimate (`EstimateError.NotFinite`). The other measures keep theirs.
- `one_day(clinic, experiment.replication(17))?` runs replication 17 alone, with the numbers it had in the experiment.

To compare two systems, run both with the same seed and the same stream numbers, and give the two lists of values to `compare_paired`. The random numbers they share cancel in the difference.

## In turn or on tasks

`experiment.run() { r => .. }` runs the replications one after another. It needs no service, and its function may change what it captures.

`experiment.run_parallel(workers) { r => .. }` runs up to `workers` at a time. It needs `std.tasks.Tasks`, which the application's `main` provides; Blood does not let a library do that. The function may read what it captures and not change it, which the compiler checks.

A replication that fails ends the experiment with `ExperimentError.Failed { replication, reason }`, where `reason` is the text of its error. For the error itself run that replication alone.

## What is guaranteed

- **The same bits.** The records and the estimates are the same to the last bit for `run`, and for `run_parallel` with any number of workers and any order in which the replications finish. Each replication builds a simulation of its own, its record is stored by its index, and the estimates add the records up in that order. `parallel_tests.blood` compares every bit for 1, 2, 4 and 8 workers, for shuffled orders, and for replications made to finish last first.
- **The same failure.** If several replications would fail, the one with the lowest index is reported, as when they run in turn.
- **Independent numbers.** Replication `n` starts each stream at substream `n`. Substreams are 2^76 numbers apart. More replications never change the ones before.

## What is not

- The function has to depend on the replication alone. If it reads a clock or a counter that other replications change (an atomic, a mutex), the results depend on the order in which things happen.
- Same bits means the same program on the same kind of machine. `ln` and other functions of the standard library may round differently elsewhere; that has not been tested.
- The interval is right for measures that are close to normal, as averages over long replications are, and only covers chance. Too short a warm-up shifts the mean, and no interval shows that.
- A trap in one replication, such as an index out of bounds, ends the whole program.
- A surrounding `with_timeout` does not cut the experiment short: it waits until all replications are over and then reports the timeout.
- All replications that are running are in memory together. A clinic with 200,000 patients takes about 250 MB, because the model keeps every observation until it is finished, so eight workers took 1.9 GB.

## Why the worker loop is written by hand

The standard library has `std.tasks.for_n_bounded`, which hands out numbers to a given number of workers. With Blood 0.0.28 a library cannot put a closure of its caller inside the closure it passes on:

```blood
pub fn refused<R: std.Portable>(n: u64, one: |u64| -> R from {}) -> Vec<R> needs { std.tasks.Tasks } {
    std.tasks.for_n_bounded(n, 2) { k => one(k) }
}
```

```
[access] rejected worker_violation: parallel callbacks can only read captures: pass the data
workers need and keep pinned state on the caller. Generic captures and direct fork views must be
Shareable; values moved across threads must be Portable
```

A `fork { one(k) }` in the same place is accepted, and the compiler still refuses a caller whose closure changes a capture. `parallel.blood` therefore forks its workers itself. `std.tasks.all_n` was not an option either: of several failures it returns the one that happened first.
