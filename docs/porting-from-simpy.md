# Porting a SimPy model to simpulse

For readers who know SimPy and no Blood. Everything here comes from porting the seven examples of the SimPy 4.1.2 documentation to simpulse; the ports are in `examples/`. Each prints the same lines as its original, for the published seed and for 200 more. (Event Latency draws nothing; there it is 200 horizons.) The rows of the table on random numbers, results and replications come from `examples/mmc`, which is not a port. What was not tried is not described, or is marked as such.

simpulse is at version 0.2.0 and Blood is pre-alpha (0.0.30). Names can change.

## The shift

A SimPy process is a generator. It runs until it yields an event, sleeps, and goes on at the same line, with its local variables still there.

A simpulse process is a state machine. It is a value, usually one variant of an enum. When something it waits for happens, the kernel calls its `step` with the current state and a `Wake` that says what happened. `step` does the work up to the next wait and returns the next state. So:

- each `yield` becomes a variant;
- the local variables that are needed after the `yield` become the fields of that variant;
- the code between two `yield`s becomes the arm of the first one.

The same model in both. Two customers share one counter, and each is served for 3.

```python
def customer(env, name, counter):
    with counter.request() as req:
        yield req
        print(f'customer {name} served at {env.now}')
        yield env.timeout(3.0)

env = simpy.Environment()
counter = simpy.Resource(env, capacity=1)
env.process(customer(env, 0, counter))
env.process(customer(env, 1, counter))
env.run()
```

```
linear enum Customer {
    Arriving { counter: simpulse.ResourceId },
    Waiting,
    Served { unit: simpulse.Unit },
    Gone,
}

impl simpulse.Process for Customer {
    fn step(move c: Customer, wake: simpulse.Wake, pid: u64, mut sim: simpulse.Sim, mut born: Vec<Customer>) -> Customer {
        match move c {
            .Arriving { counter } => {
                sim.request(counter, pid)
                Customer.Waiting
            }
            .Waiting => match sim.collect() {
                .Some(unit) => {
                    sim.observe(pid, sim.now())
                    sim.hold(pid, 3.0)
                    Customer.Served { unit }
                }
                .None => Customer.Waiting
            },
            .Served { unit } => {
                sim.release(move unit)
                sim.end(pid, 0.0)
                Customer.Gone
            }
            .Gone => Customer.Gone
        }
    }

    fn close(move c: Customer, pid: u64, mut sim: simpulse.Sim) {
        match move c {
            .Served { unit } => sim.release(move unit),
            .Arriving { .. } => {}
            .Waiting => {}
            .Gone => {}
        }
    }
}

let m = simpulse.Model.new<Customer>()
let counter = m.sim.add_resource(1)
m.spawn(Customer.Arriving { counter })
m.spawn(Customer.Arriving { counter })
m.run()
let report = simpulse.Model.finish(move m)?
let out = ""
for o in report.observations {
    out.push("customer ${o.key} served at ${o.value}\n")
}
```

This code is kept running by [guide_tests.blood](../examples/porting/guide_tests.blood). It says `0.0` where Python says `0`, because simpulse has no integer times for processes.

Four things have no counterpart in the Python version:

- `pid` is the number of the running process. Every call that makes it wait takes it.
- `born` receives the processes that this one creates with `sim.spawn`.
- `sim.end` says that the process is over, which a generator says by returning. The number is the return value, for those who wait for the end of the process.
- `close` is called for each process when the model is finished. A process that holds a unit gives it back there.

All processes of a model are variants of one enum. SimPy's `source` and `customer` are two functions; in simpulse they are two groups of variants.

## Recipes

| SimPy | simpulse | Used in |
| --- | --- | --- |
| `yield env.timeout(d)` | `sim.hold(pid, d)` and return the next state | [bank.blood:37](../examples/bank_renege/bank.blood#L37) |
| `env.process(f(..))` | `sim.spawn(mut born, State)` in a step, `m.spawn(State)` before the run. Both return the pid | [bank.blood:36](../examples/bank_renege/bank.blood#L36), [shop.blood:136](../examples/machine_shop/shop.blood#L136) |
| `with res.request() as req: yield req` | `sim.request(r, pid)`; when woken, `sim.collect()` gives the unit; `sim.release(move unit)` where the `with` block ends | [carwash.blood:45](../examples/carwash/carwash.blood#L45), [carwash.blood:48](../examples/carwash/carwash.blood#L48), [carwash.blood:59](../examples/carwash/carwash.blood#L59) |
| `yield req \| env.timeout(p)` | `sim.any_of(pid, [request, patience])` with the tickets that `sim.request` and `sim.hold` returned | [bank.blood:44](../examples/bank_renege/bank.blood#L44) |
| `if req in results` | `sim.collect_for(request)`: `.Some(unit)` or `.None` | [bank.blood:49](../examples/bank_renege/bank.blood#L49) |
| leaving the `with` block without the unit | `sim.leave(request)` | [bank.blood:57](../examples/bank_renege/bank.blood#L57) |
| `yield env.process(f(..))` | `let p = sim.spawn(..)`, then `sim.await_end(p, pid)`; the other process calls `sim.end(pid, value)` in its last step | [carwash.blood:52](../examples/carwash/carwash.blood#L52), [carwash.blood:69](../examples/carwash/carwash.blood#L69) |
| a list of resources or stores | keep the first id: `first.number() + i` is the number of the one added `i` later, and `sim.store_at(n)` or `sim.resource_at(n)` gives its id | [pipes.blood:39](../examples/process_communication/pipes.blood#L39) |
| `e = env.event()` | `m.sim.add_signal()` | [theater.blood:111](../examples/movie_renege/theater.blood#L111) |
| `e.succeed()` | `sim.fire(s, value)`; the value is a number and has to be given | [theater.blood:72](../examples/movie_renege/theater.blood#L72) |
| `yield req \| e` | `sim.any_of(pid, [sim.request(..), sim.wait(s, pid)])` | [theater.blood:53](../examples/movie_renege/theater.blood#L53) |
| `p.interrupt()` | `sim.interrupt(p, cause)`; the cause is a number and has to be given | [shop.blood:88](../examples/machine_shop/shop.blood#L88) |
| `except simpy.Interrupt` around a `yield` | `if wake is .Interrupted { .. }` in the arm of that `yield` | [shop.blood:66](../examples/machine_shop/shop.blood#L66) |
| `except simpy.Interrupt` of a preempted user | `if wake is .Preempted { .. }`: a wake of its own | [shop.blood:106](../examples/machine_shop/shop.blood#L106) |
| `PreemptiveResource(env, n)`, `request(priority=1)` | `m.sim.add_preemptive_resource(n)`, `sim.request_with(r, pid, 1, true)` | [shop.blood:133](../examples/machine_shop/shop.blood#L133), [shop.blood:68](../examples/machine_shop/shop.blood#L68) |
| `Container(env, capacity, init=level)` | `m.sim.add_container(capacity, level)` | [station.blood:130](../examples/gas_station/station.blood#L130) |
| `yield c.get(x)`, `yield c.put(x)` | `sim.draw(c, x, pid)`, `sim.fill(c, x, pid)` | [station.blood:60](../examples/gas_station/station.blood#L60), [station.blood:96](../examples/gas_station/station.blood#L96) |
| `c.level`, `c.capacity` | `sim.level(c)`, `sim.container_capacity(c)` | [station.blood:76](../examples/gas_station/station.blood#L76) |
| `Store(env, capacity=n)` in front of a machine | `m.sim.add_store(n)`; see "A buffer that blocks the machine before it" | [buffer_tests.blood](code/buffer_tests.blood) |
| `Store(env)` | `m.sim.add_store(std.u64.MAX)` | [cable.blood:56](../examples/event_latency/cable.blood#L56) |
| `yield s.put(x)`, `x = yield s.get()` | `sim.put(s, item, pid)`, `sim.get(s, pid)`; the wake `.Got { item, .. }` has the item | [cable.blood:33](../examples/event_latency/cable.blood#L33), [cable.blood:38](../examples/event_latency/cable.blood#L38) |
| `env.now` | `sim.now()` | [bank.blood:48](../examples/bank_renege/bank.blood#L48) |
| `env.run()`, `env.run(until=t)` | `m.run()`, `m.run_until(t)`. Events at exactly `t` do not happen, as in SimPy | [bank.blood:94](../examples/bank_renege/bank.blood#L94), [carwash.blood:99](../examples/carwash/carwash.blood#L99) |
| `env.run(until=proc)`, `env.run(until=event)` | `m.run_until_ended(p)`, `m.run_until_fired(s)` | [simpy_table_tests.blood](code/simpy_table_tests.blood) |
| constants of the module | `const`, or a struct that each state carries | [bank.blood:7](../examples/bank_renege/bank.blood#L7) |
| variables of the module, attributes of shared objects | a series: `sim.series_value(s, i)`, `sim.set_series_value(s, i, x)`; see "Model data" | [theater.blood:70](../examples/movie_renege/theater.blood#L70) |
| `random.expovariate(1 / mean)` | `stream.draw(dist)` with `simpulse.Dist.exponential(mean)?`, made before the model; the process owns the `RngStream`. See "When random draws happen" | [clinic.blood:39](../examples/mmc/clinic.blood#L39) |
| `waits.append(x)` and a mean at the end | `sim.observe(KEY, x)`; after the run `report.tally(KEY, 0.0).mean()`, or `r.mean(report, KEY)` in a replication | [clinic.blood:114](../examples/mmc/clinic.blood#L114) |
| a loop over seeds | `simpulse.Experiment`, which also gives confidence intervals; see [experiments.md](experiments.md) | [main.blood:14](../examples/mmc/main.blood#L14) |
| `print` in a process | `sim.observe(key, value)`, and print after the run | [bank.blood:41](../examples/bank_renege/bank.blood#L41), [bank.blood:105](../examples/bank_renege/bank.blood#L105) |

## A machine that breaks down

SimPy's Machine Shop breaks a machine with an interrupt from a second process. For most shops there is a shorter way: **a machine knows itself when it will break down**. It is a process that owns its random streams and the running hours it has left. It takes a job from a store, and holds until the job is done or its hours are up, whichever comes first. After the repair it finishes the work that was left. [examples/job_shop](../examples/job_shop/) is the whole model, with rush jobs, an experiment and its checks; start from it.

What a mill takes along, and the states it can be in:

<!-- part of: examples/job_shop/shop.blood -->
```blood
// What a mill takes along from state to state.
priv struct Mill {
    // The running hours until the next breakdown.
    hours_left: f64,
    uptime: simpulse.Dist,
    repair: simpulse.Dist,
    uptimes: simpulse.RngStream,
    repairs: simpulse.RngStream,
}

// The processes: one source and the mills. No state holds a `simpulse.Unit`, so this is not a `linear
// enum`; a `Mill` owns random streams, so it cannot be `@derive(Copy)` either. It is a plain enum,
// taken apart with `match move`. `mill` stands last in every variant, because Blood 0.0.30 moves only
// the last owned field of a pattern and copies the others.
enum Actor {
    // Waits for the arrival of job `next`.
    Source { next: u64, jobs: Jobs },
    // Waits for a job.
    Idle { jobs: Jobs, mill: Mill },
    // Runs until the job is done.
    Finishing { jobs: Jobs, mill: Mill },
    // Runs until the mill breaks down, with `left` hours of the job still to do.
    Failing { left: f64, jobs: Jobs, mill: Mill },
    // Stands still until it is repaired.
    InRepair { left: f64, jobs: Jobs, mill: Mill },
    Done,
}
```

How it runs a job, new or resumed:

<!-- part of: examples/job_shop/shop.blood -->
```blood
// Runs the mill on a job that needs `work` more hours: to its end, or until the mill breaks down if
// that comes first. The mill knows when that will be, so nobody has to interrupt it.
priv fn run_mill(mut sim: simpulse.Sim, pid: u64, work: f64, jobs: Jobs, move mill: Mill) -> Actor {
    if work <= mill.hours_left {
        mill.hours_left -= work
        sim.hold(pid, work)
        return Actor.Finishing { jobs, mill }
    }
    sim.hold(pid, mill.hours_left)
    Actor.Failing { left: work - mill.hours_left, jobs, mill }
}
```

And the arms of `step` (`take_job` calls `sim.get` and returns `Actor.Idle`; the hours until the first breakdown are drawn when the mill is made):

<!-- part of: examples/job_shop/shop.blood -->
```blood
.Idle { jobs, mill } => {
    // The first wake is `Wake.Start`; every later one brings a job.
    let .Got { item, .. } = wake else { return take_job(mut sim, pid, jobs, move mill) }
    let job = item.handle
    let wait = sim.now() - sim.series_value(jobs.arrivals, job)
    if sim.series_value(jobs.rush, job) > 0.0 {
        sim.observe(RUSH_WAIT, wait)
    } else {
        sim.observe(NORMAL_WAIT, wait)
        // The mean of ones and zeros is the share of the ones.
        sim.observe(IS_LONG, if wait > LONG_WAIT { 1.0 } else { 0.0 })
    }
    run_mill(mut sim, pid, sim.series_value(jobs.works, job), jobs, move mill)
}
.Finishing { jobs, mill } => take_job(mut sim, pid, jobs, move mill),
.Failing { left, jobs, mill } => {
    sim.hold(pid, mill.repairs.draw(mill.repair))
    Actor.InRepair { left, jobs, mill }
}
.InRepair { left, jobs, mill } => {
    mill.hours_left = mill.uptimes.draw(mill.uptime)
    run_mill(mut sim, pid, left, jobs, move mill)
}
```

- **Which mill is it?** A `Resource` hands out units that have no identity, so a job that holds one cannot say which machine it is on. Machines that are processes and take jobs from a store have their own hours, streams and history.
- **Rush jobs** come first because the store is a priority store and the key of a rush job is smaller; see "Equal keys in a priority store" below.
- **A mill without breakdowns** has the uptime `simpulse.Dist.constant(1.0e12)?`; see "Distributions".

### When something else decides about the breakdown

If a machine fails with others, by the calendar or while it is idle, another process interrupts it with `sim.interrupt(mill, cause)`. The mill keeps the time at which its job would be done, so that it knows what is left. These are the arms of the idle and of the working mill, from [breakdown_tests.blood](code/breakdown_tests.blood):

<!-- part of: docs/code/breakdown_tests.blood -->
```blood
.Idle { queue, job } => {
    if wake is .Got { item, .. } {
        // The key of an item is its work.
        sim.hold(pid, item.key)
        return Mill.Milling { queue, ends: sim.now() + item.key }
    }
    // An idle mill has been interrupted. Nothing breaks, but it has to go back to its
    // `get`: otherwise the next job leaves the queue for a mill that never hears of it.
    sim.rejoin(job)
    Mill.Idle { queue, job }
}
.Milling { queue, ends } => {
    if wake is .Interrupted { .. } {
        // The hold for the job does not wake the mill any more.
        sim.hold(pid, REPAIR)
        return Mill.InRepair { queue, left: ends - sim.now() }
    }
    sim.observe(pid, sim.now())
    Mill.Idle { queue, job: sim.get(queue, pid) }
}
```

**`sim.rejoin(job)` is the line that is easy to forget.** Without it the next job leaves the queue for a mill that never hears of it. The run ends without an error, with no job in the store and nobody unfinished; the only sign is a job too few in the results.

## A buffer that blocks the machine before it

A lathe puts its parts on a rack in front of a grinder, and the rack holds five. When it is full, the finished part stays in the lathe and the lathe stands still. In a model this needs nothing special: **the part keeps the `Unit` of its lathe while it waits for room, and releases it when it has some.** There are two ways to wait.

**If nobody goes ahead of anybody**, the rack is a store with a limit, `m.sim.add_store(5)`. A `sim.put` into a full store waits, as `yield store.put(x)` does. These are the two arms of the part, from [buffer_tests.blood](code/buffer_tests.blood):

<!-- part of: docs/code/buffer_tests.blood -->
```blood
.OnLathe { rack, key, lathe } => {
    // Waits while the rack is full. The lathe goes into the next state and is not released.
    sim.put(rack, simpulse.Item { key, handle: pid }, pid)
    Part.Unloading { lathe }
}
.Unloading { lathe } => {
    // `Wake.Stored`: the part is on the rack.
    sim.release(move lathe)
    sim.observe(UNLOADED, pid.to_f64())
    sim.end(pid, 0.0)
    Part.Gone
}
```

And the grinder, a process that takes one part after the other:

<!-- part of: docs/code/buffer_tests.blood -->
```blood
.Grinder { rack } => {
    if wake is .Got { item, .. } {
        sim.observe(TAKEN, item.handle.to_f64())
        sim.hold(pid, 10.0)
    } else {
        // The start, or the end of a pass.
        sim.get(rack, pid)
    }
    Part.Grinder { rack }
}
```

Puts that wait enter in the order of the calls. That is so in a priority store too: the key decides which part leaves first and not which one gets in. SimPy does the same.

**If some parts go ahead**, for example rework before what is still in the lathes, make the places on the rack a priority resource, `m.sim.add_priority_resource(5)`. A part asks for a place with its priority, and gives it back when the grinder takes it. From [examples/flow_line](../examples/flow_line/), where a failed part asks with `FIRST`:

<!-- part of: examples/flow_line/shop.blood -->
```blood
.Turning { part, floor, lathe } => {
    // The part asks for a place and keeps its lathe. This is all it takes to block.
    sim.observe(BLOCKED, 1.0)
    sim.request_with(floor.places, pid, SECOND, false)
    Actor.Blocking { part, floor, lathe }
}
.Blocking { part, floor, lathe } => match sim.collect() {
    .Some(place) => {
        // If a place was free, this is the same moment, and the two changes cancel.
        sim.observe(BLOCKED, -1.0)
        sim.release(move lathe)
        sim.get(floor.grinder, pid)
        let pass = number_of(mut sim, floor, part, FIRST_PASS).to_u64()
        Actor.OnRack { part, pass, floor, place }
    }
    .None => Actor.Blocking { part, floor, lathe }
},
```

Then the rack is no store that a grinder could take from. In the example the part goes and gets the grinder itself; "A counter that belongs to a machine" below shows how.

The two `sim.observe` lines measure how long the lathes stand blocked; see [How long a machine stands still](experiments.md#how-long-a-machine-stands-still).

## Pitfalls

### Model data

A SimPy model keeps its data in module-level variables, dictionaries or objects, and every process can change them. In simpulse a process state belongs to one process, so what several processes share is kept by the simulation state.

**A number that many processes read and change** is a value of a series. `m.sim.add_series([50.0, 50.0, 50.0])` adds the numbers before the run, `sim.series_value(s, i)` reads one, and `sim.set_series_value(s, i, x)` changes it; a change wakes nobody. Two of the seven examples need this: the number of tickets left in Movie Renege ([theater.blood:70](../examples/movie_renege/theater.blood#L70)) and the flag `broken` in Machine Shop. The tape of random draws counts its place in one too. The values are all `f64`, and a series keeps the length it was added with. Look first whether the variable belongs to somebody.

**A variable that belongs to one process** is a field of its states. A machine that is a process counts its own parts there.

**A counter that belongs to a machine** which the parts use in turn can be handed on from part to part. Make the machine a store with a single item: who has the item has the machine, and the `handle` of the item is the counter. "Every third stroke takes longer", from [counter_tests.blood](code/counter_tests.blood):

<!-- part of: docs/code/counter_tests.blood -->
```blood
.Waiting { press } => {
    let .Got { item, .. } = wake else { return Job.Waiting { press } }
    let strokes = item.handle + 1
    sim.hold(pid, if strokes % EVERY == 0 { 5.0 } else { 1.0 })
    Job.Pressing { press, strokes }
}
.Pressing { press, strokes } => {
    sim.observe(strokes, sim.now())
    // Gives the press to the next job, with the new count.
    sim.put(press, simpulse.Item { key: 0.0, handle: strokes }, pid)
    sim.end(pid, 0.0)
    Job.Gone
}
```

Put the item in before the run, with `m.sim.stock(press, simpulse.Item { key: 0.0, handle: 0 })`. [examples/flow_line](../examples/flow_line/) has a grinder of this kind, which is serviced after every 25 parts. Two things to know: the machine has to be got before its counter can be read, so nobody else can look at it; and `sim.get` is a wait, even if it ends at the same time, so a port that must repeat the order of the original's events may not be able to use it. A counter that others read at any time is a value of a series.

**Data that never changes** belongs in constants or in a small struct of ids that each state carries, such as `Bank` or `Shop`. Each id and each number takes 8 bytes, and `blood lint` reports a `@derive(Copy)` struct of more than 64 (`large_copy_struct`), so there is room for eight. If yours is larger:

- Make a `const` of what is the same in every run.
- Put numbers that belong together into one series and not into several. In `examples/flow_line` the numbers of part `n` are the entries from `n * NUMBERS` on, so one id does for five numbers.
- Give a state only the ids that it and the states after it need.
- Keep one id for a row of resources or stores that were added one after the other; see "a list of resources or stores" in the table above.

### States hold small values only

In Blood 0.0.30, `match move` moves only the last binding of a pattern and copies the other owned ones. A list or a text in a state is therefore copied each time the process is woken. The ports avoid this: their states hold numbers, ids, tickets and units, and lists are given to `sim.add_series`. For the measurement see `spike/copies`.

### Printing

`step` cannot print. The compiler refuses it, because the trait gives a process no access to the console. (Blood's `dbg(expr)` is the exception: in a dev build it writes the line and the value to the error stream, which helps while looking for a mistake and is silent in a release build.) A port notes what happened with `sim.observe`, which adds the time, and prints when the run is over. An observation is a key and one number, so the ports pack the kind of line and the number of the customer into the key.

The lines come out only if the run succeeds. If the model makes an error, `Model.finish` fails and the observations are lost with it.

Python's `f'{x:.4f}'` is `std.text.fmt_f64_fixed_ties_even(x, 4)`, and widths have to be padded by hand ([format.blood](../examples/porting/format.blood)). On 400,000 values, with 1 to 4 decimals, the two gave the same text. The function without `ties_even` was not compared.

### When random draws happen

To give the same results as the original, a port must make its draws in the same order. A SimPy process draws while its generator runs, so the order of the draws is the order of the steps, and of the lines within a step.

- Put each draw in the arm that has the code around it in Python. The time a customer needs at the counter is drawn when the counter is granted, not on arrival; a customer who gives up never draws it.
- `env.process(..)` and `sim.spawn(..)` do not run the new process at once. In `source`, the time to the next customer is drawn before the new customer draws its patience, although the line stands below the call.
- A draw in the argument of a `yield`, as in `yield env.timeout(random.expovariate(..))`, happens before the wait. It belongs to the arm that calls `sim.hold`, not to the arm that is woken.

The ports have to repeat Python's numbers. A model that need not do so takes its numbers from `simpulse.RngStream`, one stream for each source of randomness, each owned by the process that draws from it. The results then agree with SimPy's on average and not line by line. A stream can also read recorded numbers (`RngStream.from_variates`), but it belongs to one process; here all processes draw from one sequence, as they do from Python's `random`, so the ports share a tape, whose place is a value of a series ([tape.blood](../examples/porting/tape.blood)).

The ports read draws that the original recorded, and fail if any are left over. For Movie Renege and Machine Shop, which print only a summary, that check says more than the output.

### Every wake comes to the current state

A SimPy process hears only of the event that it yields. A simpulse process is woken for everything it asked for, in whatever state it is then. Three cases:

- **Two waits without a condition.** If a process asks for a unit and a hold, and does not combine them with `any_of`, the hold still wakes it after the unit has come. In Bank Renege without `any_of`, a customer who was to be served until 5 left at 2, when the patience ended. Use `any_of`, or cancel the other wait.
- **An operation nobody waits for.** `store.put(x)` without `yield` is common in SimPy. In simpulse the process gets a `Stored` wake for it all the same. The generator of Process Communication has to ignore that wake ([pipes.blood](../examples/process_communication/pipes.blood)); without the test it sent messages at the wrong times and drew more numbers than the original. A process that ends in the same step, with `sim.end`, does not hear of it.
- **The first step.** `Wake.Start` calls the same `step`. A process that loops, such as a source, has to tell the start from the end of a hold, or needs a variant of its own for the start.

### A unit must be given back

A `Unit` cannot be dropped or copied. If an arm forgets it, the program does not compile. The message names the whole `match`, not the arm, so look for the arm that ends without `release` or without putting the unit into the next state. `close` has to give it back too.

After a preemption the process still has the `Unit` and has to release it, although that frees nothing.

The reverse also exists: if a process is granted a unit and does not collect it in that step, the run ends with `UncollectedGrant`.

### Three kinds of process enum

What the variants hold decides how the enum is declared, and the compiler refuses the wrong form.

| The variants hold | Declare | Take apart with | `close` | Example |
| --- | --- | --- | --- | --- |
| a `Unit` in at least one variant | `linear enum` | `match move a` | an arm for each variant; releases the unit | [bank.blood](../examples/bank_renege/bank.blood) |
| no `Unit`, but something that is owned, such as an `RngStream` or a `Dist` | `enum` | `match move a` | empty | [shop.blood](../examples/job_shop/shop.blood) |
| numbers, ids and tickets only | `@derive(Copy)` and `enum` | `match a` | empty | [cable.blood](../examples/event_latency/cable.blood) |

`@derive(Copy)` on the second kind is refused with `invalid_copy`, and `linear enum` on the second or third with `linear_not_consumed`, the message about a unit that was forgotten.

### An interrupted `get` still takes an item

An interrupt takes a process away from what it waits for. A request for a unit is the exception: it stays in its queue and wakes the process later. A `sim.get` is not a request in this sense. It stays in line too, but it no longer wakes anybody, so the next item leaves the store and is lost. The same goes for the amount of a `sim.draw`. SimPy does this too, if a process catches the interrupt and does not yield the same `get` again.

In the step that hears `Wake.Interrupted`, call `sim.rejoin(ticket)` to go on waiting, or `sim.cancel(ticket)` to leave the line. If the item has come at the very moment of the interrupt, `rejoin` still brings it, but `cancel` returns `false` and the item is lost. So prefer `rejoin`, and keep the ticket of every `sim.get` in the state if the process can be interrupted.

### Equal keys in a priority store

Items with equal keys do not leave a `PriorityStore` in the order in which they came; SimPy's do not either. Keys such as 0 for a rush job and 1 for a normal one therefore shuffle the jobs of each class. Number the jobs, and give a rush job a lead that no number reaches:

<!-- part of: docs/code/recipes_tests.blood -->
```blood
let by_number: f64 = if urgent { n.to_f64() - 1.0e12 } else { n.to_f64() }
```

A `PriorityResource` needs no such care: requests of equal priority are served in the order in which they were made.

### Distributions

- **`simpulse.Dist.lognormal` takes the mean and the deviation of the logarithm**, as Python's `random.lognormvariate` does. If you know those of the times themselves ("two hours, give or take one and a half"), convert them:

  <!-- part of: docs/code/recipes_tests.blood -->
  ```blood
  fn lognormal_work(mean: f64, deviation: f64) -> simpulse.Dist fails { simpulse.DistError } {
      let variance = std.f64.ln(1.0 + (deviation / mean) * (deviation / mean))
      let work = simpulse.Dist.lognormal(std.f64.ln(mean) - variance / 2.0, std.f64.sqrt(variance))?
      work
  }
  ```

- **There is no "never".** Infinity is refused. A constant longer than any run does it: `simpulse.Dist.constant(1.0e12)?`.

### `leave` and `cancel`

`sim.leave(request)` is what the end of a `with` block does. It is right as long as the unit has not been collected; after that, use `sim.release`. `sim.cancel(request)` is SimPy's `req.cancel()`: if the unit has been granted at the same moment, it returns `false`, and the unit still comes.

For a port of a `with` block use `leave`. In Bank Renege and Movie Renege, `cancel` gave the same output for 30 seeds, because it takes a grant and the end of the patience at exactly the same time to tell them apart. A test that passes does not show that `cancel` is right.

A call that gives nothing up at all shows at once: Bank Renege stopped with a model error.

### A process that is finished should call `sim.end`

A generator ends when it returns. A state machine ends when it calls `sim.end`. After a last state such as `Gone` without it, the process is asleep and not over. Times, observations and `Report.unfinished` are the same as with it, and no error is reported, but:

- **Who waits for its end waits for ever.** Without `sim.end` in the washing process, the cars of Carwash did.
- `sim.has_ended` stays `false`, and `sim.interrupt` wakes the process instead of ending the run with `ModelError.EndedProcess`.
- **Its memory is not used again before the run is over**, whatever `closes_quietly` says. A clinic with a million patients took 1,118 MB without `sim.end`, 628 MB with it, and 51 MB with it and `closes_quietly` (Apple M1 Pro, one run each, nothing observed).

[ending_tests.blood](code/ending_tests.blood) shows all of this except the megabytes. So call it always, in the step that returns the last state, also if nobody waits for the process.

The kernel still keeps the last state of a process that has ended, to give it to `close`, unless the type says that `close` does nothing with such a state: `fn closes_quietly() -> bool { true }` ([bank.blood:85](../examples/bank_renege/bank.blood#L85)). It is right if a process holds no unit when it ends. The ports whose processes end say so.

After `sim.end` the process is never woken again. If it left a request in a queue, the grant is a model error, so give the request up with `sim.leave` first.

### Do not merge processes

In Carwash the car could hold for five minutes itself, without a washing process. The times would be the same and the order of the lines would not: a process that ends makes an event, and other processes run before the one that waits for it. If the order of events at equal times matters, keep the processes of the original.

### Errors come at the end

No call on `Sim` fails. The first mistake ends the run and comes out of `Model.finish`. A program that lets it leave `main` prints `blood failure: simpulse.ModelError` and not which error it was. Catch it and print it, as [the README's first model](../README.md#a-first-model) does: `the model is wrong: ModelError.BadDelay { pid: 1 }`. Between the run and `Model.finish`, `m.sim.failure()` has the same answer. An experiment fails with `simpulse.ExperimentError.Failed { replication, reason }`, whose `reason` is this text; [main.blood](../examples/job_shop/main.blood) of the job shop catches it.

Because a `Model` has to be finished, `?` cannot be used on other calls while there is one. The ports keep such a result in a variable and look at it after `Model.finish`.

### What `Report` says

`Report.unfinished` is the number of processes that still waited when the run stopped, and `units_reclaimed` the number of units they held. After `run_until` neither has to be 0. With the published seeds:

| Example | `now` | `events` | `unfinished` | `units_reclaimed` |
| --- | --- | --- | --- | --- |
| Bank Renege | 47.5 | 20 | 0 | 0 |
| Carwash | 20 | 37 | 3 | 1 |
| Gas Station | 1000 | 114 | 2 | 0 |
| Movie Renege | 120 | 465 | 1 | 0 |
| Machine Shop | 40320 | 38494 | 21 | 1 |

In Carwash the three are the setup process, the last car and its washing process. After `m.run()`, `unfinished` above 0 means that somebody waits for something that will not come. `events` counts wakes, not SimPy's events.

## What cannot be ported today

Met while porting:

- **Output during the run.**
- **A helper that waits**, SimPy's `yield from use(machine)`. A part of a process that waits cannot be written once and called from several kinds of process: its states are variants of each enum that uses it.
- **Functions in a state.** A state cannot hold a function, so a rule that SimPy code passes as a callable becomes a variant or a number that a `match` decides on.
- **A unit that changes hands.** Only the process that collected a `Unit` can release it, and it can pass it on only to a process that it spawns.
- **Objects as messages.** An item of a store is a number and an index. The messages of the two store examples depend only on the time at which they were sent, so the time is the item. Text cannot be sent. Several numbers could go into a series that the sender adds with `sim.add_series`, with its index as the item; this was not tried.
- **Lists in the shared data.** Movie Renege has a dictionary of events. The port adds the three signals one after the other and computes their ids from the first one. For stores, containers and resources `sim.store_at`, `sim.container_at` and `sim.resource_at` do this; for a signal the port writes `simpulse.SignalId { index: .. }`.

From section 6 of [m3-design.md](m3-design.md), not met in the examples:

- events that fail, and processes that raise an exception;
- waiting for one's own release, as in `yield res.release(req)`;
- causes of interrupts, values of signals and return values of processes that are not numbers.

A filter of a `FilterStore` is one of four fixed kinds and cannot look at several attributes ([section 4](m3-design.md#4-what-the-later-types-stand-on)).

Two of the originals can stop with a Python exception where the port goes on. Movie Renege raises a `TypeError` if a movie is not sold out, because its test `if theater.sold_out[movie]` is always true; the port leaves the movie out. Machine Shop does not catch an interrupt that comes while it yields the request, which needs two events at the same time; the port asks again. Neither case came up in the comparisons.

## The examples in numbers

`compare.sh` in each directory runs both sides on the same draws and compares the output byte by byte; `examples/compare.sh` runs all seven, and CI does so with 40 seeds. Each of the 200 seeds, 1001 to 1200, was run at two sizes.

| Example | Sizes | Result | Lines compared |
| --- | --- | --- | --- |
| Bank Renege | 5 and 200 customers | `seeds=200 differ=0` | 102678 |
| Carwash | 20 and 1000 minutes | `seeds=200 differ=0` | 122398 |
| Gas Station Refueling | 1000 and 50000 seconds | `seeds=200 differ=0` | 146983 |
| Movie Renege | 120 and 240 minutes | `seeds=200 differ=0` | 2800 |
| Machine Shop | 4 and 12 weeks | `seeds=200 differ=0` | 4800 |
| Process Communication | 100 and 2000 time units | `seeds=200 differ=0` | 159574 |
| Event Latency | horizons 1 to 200, and ten times each; there are no seeds, as it draws nothing | `seeds=200 differ=0` | 43516 |

Lines of code, without blank lines, comments and docstrings. The original is counted as published. The port is the file with the model and `main.blood`. The ports share another 38 lines in `examples/porting`: the tape and the number formats.

| Example | SimPy | simpulse |
| --- | --- | --- |
| Bank Renege | 33 | 105 |
| Carwash | 38 | 110 |
| Gas Station Refueling | 46 | 144 |
| Movie Renege | 60 | 116 |
| Machine Shop | 70 | 133 |
| Process Communication | 50 | 87 |
| Event Latency | 28 | 60 |

Run time in seconds of the whole program, three runs each, on an Apple M1 Pro on 31 December 2026. The SimPy side draws from `random` and records nothing; the simpulse side reads the draws from a file, which is part of its time. Both sides wrote their output to a pipe, and it was the same. Other programs were running (load average 2 to 4), so the numbers show an order of magnitude. At the small sizes the SimPy time is mostly the start of Python.

| Example | Size | SimPy | simpulse |
| --- | --- | --- | --- |
| Bank Renege | 500 customers | 0.05, 0.05, 0.05 | 0.003, 0.003, 0.003 |
| Bank Renege | 200,000 customers | 1.97, 2.04, 1.94 | 0.141, 0.142, 0.141 |
| Carwash | 2,000 minutes | 0.05, 0.05, 0.05 | 0.004, 0.004, 0.004 |
| Carwash | 1,000,000 minutes | 1.39, 1.38, 1.39 | 0.117, 0.115, 0.114 |
| Gas Station Refueling | 100,000 seconds | 0.06, 0.06, 0.06 | 0.004, 0.004, 0.004 |
| Gas Station Refueling | 10,000,000 seconds | 1.22, 1.18, 1.18 | 0.059, 0.059, 0.059 |
| Movie Renege | 12,000 minutes | 0.08, 0.08, 0.08 | 0.007, 0.007, 0.007 |
| Movie Renege | 12,000 minutes, 5000 tickets | 0.18, 0.18, 0.17 | 0.009, 0.009, 0.009 |
| Machine Shop | 400 weeks | 4.91, 4.87, 4.96 | 0.314, 0.314, 0.312 |
| Process Communication | 10,000 time units | 0.07, 0.08, 0.08 | 0.010, 0.008, 0.009 |
| Process Communication | 1,000,000 time units | 2.10, 2.08, 2.08 | 0.134, 0.135, 0.133 |
| Event Latency | 10,000 time units | 0.06, 0.06, 0.06 | 0.005, 0.005, 0.005 |
| Event Latency | 1,000,000 time units | 1.24, 1.23, 1.23 | 0.066, 0.066, 0.065 |

The last line for Movie Renege has 5000 tickets for each movie instead of 50, on both sides. With a longer horizon alone, nothing happens after the movies are sold out except arrivals that leave at once.
