# From SimPy to simpulse

A lookup for people and coding agents who know SimPy: for each part of SimPy 4.1.2 that a model touches, the simpulse call that does the same, or "no counterpart" and what to do instead. simpulse is at version 0.2.0 and needs Blood 0.0.30.

The code in the simpulse column is compiled and tested: [docs/code/](code/) has every piece of it, word for word, and CI fails when a name on this page is not in the library. For the reasons behind the differences see [section 6 of the M3 design](m3-design.md#6-gaps); for whole models see [porting-from-simpy.md](porting-from-simpy.md) and [examples/](../examples/).

## The one difference in structure

A SimPy process is a generator: it stops at a `yield` and goes on at the same line, with its local variables. **A simpulse process is a state machine**: a value, usually an enum with one variant for each `yield`. When something it waits for has happened, the kernel calls `step` with the current state and a `Wake` that says what it was. `step` does the work up to the next wait, asks for that wait, and returns the next state. What a generator keeps in local variables goes into the fields of the variant.

A machine that works for 5 and pauses for 1, in SimPy:

```python
def machine(env):
    while True:
        yield env.timeout(5)
        print(f'pause at {env.now}')
        yield env.timeout(1)

env = simpy.Environment()
env.process(machine(env))
env.run(until=20)
```

and in simpulse:

<!-- part of: docs/code/machine_tests.blood -->
```blood
@derive(Copy)
enum Machine { Starting, Working, Pausing }

impl simpulse.Process for Machine {
    fn step(move m: Machine, wake: simpulse.Wake, pid: u64, mut sim: simpulse.Sim, mut born: Vec<Machine>) -> Machine {
        match m {
            .Starting | .Pausing => {
                sim.hold(pid, 5.0)
                Machine.Working
            }
            .Working => {
                sim.observe(0, sim.now())
                sim.hold(pid, 1.0)
                Machine.Pausing
            }
        }
    }

    fn close(move m: Machine, pid: u64, mut sim: simpulse.Sim) {}
}
```

<!-- part of: docs/code/machine_tests.blood -->
```blood
    let m = simpulse.Model.new<Machine>()
    m.spawn(Machine.Starting)
    m.run_until(20.0)
    let report = simpulse.Model.finish(move m)?
    let pauses = ""
    for o in report.observations { pauses.push("pause at ${o.value}\n") }
```

Both note a pause at 5, 11 and 17.

## Rules that a SimPy user does not expect

- **One type for all processes.** A model has one process type, so a source and its customers are variants of the same enum.
- **Every wake comes to the current state.** A generator hears only of the event it yields. A simpulse process is woken for everything it has asked for and not cancelled, also for a `sim.put` whose SimPy original had no `yield`. Combine waits with `sim.any_of`, or cancel the one that is no longer wanted.
- **A unit cannot be forgotten.** `simpulse.Unit` is a linear value: code that drops one does not compile. An enum with a variant that holds a unit is a `linear enum`, is taken apart with `match move`, and its `close` has an arm for every variant (`_` is refused) and releases the unit.
- **An enum without a unit has one of two forms.** If its variants hold only numbers, ids and tickets, it is `@derive(Copy)`, as above. If one owns an `RngStream` or a `Dist`, it is a plain `enum`, taken apart with `match move`, with an empty `close`; [shop.blood](../examples/job_shop/shop.blood) has one. The compiler refuses `@derive(Copy)` for it, and `linear enum` for both.
- **Collect in the step that hears of it.** A process that is granted a unit and does not call `sim.collect` or `sim.collect_for` in that step ends the run with `ModelError.UncollectedGrant`.
- **An interrupted `sim.get` still takes an item.** After an interrupt, a get stays in line but wakes nobody: the next item leaves the store and is lost, without an error. In the step that hears of the interrupt, call `sim.rejoin(job)` with the ticket of the get, or `sim.cancel(job)`. The same goes for `sim.draw`. Only a `sim.request` still wakes the process.
- **A process ends with `sim.end`.** Call it in the step that returns the last state. The results are the same without it, but whoever waits for the end waits for ever, nothing reports it, and the memory of the process is not used again during the run.
- **Mistakes come out at the end.** No call on `sim` fails. The first mistake stops the run, `m.sim.failure()` shows it, and `simpulse.Model.finish` fails with it. Catch that and print it, as [the README's first model](../README.md#a-first-model) does: a failure that leaves `main` prints only the name of its type. A `Model` is linear too and has to be finished, so make everything that can fail with `?`, such as a distribution, before the model.
- **Numbers, not objects.** Times are `f64`. Causes of interrupts and values of signals and ends are `f64` too; an item is a key and a number.
- **No output in `step`, and no variables outside the model.** Note what happens with `sim.observe(key, value)` and print it after the run. A number that all processes read and change is a value of a series: `sim.series_value` reads it, `sim.set_series_value` changes it.

## How to read the tables

`m` is the `Model`, in the code before and after the run. `sim` is the parameter of `step`; before the run, the same calls are made on `m.sim`. `pid` is the parameter of `step` too, the number of the running process. `Guest` stands for your process type. Every call that waits returns a `Ticket`. The notes name the wake that ends the wait.

## Environment

| SimPy | simpulse | Notes |
| --- | --- | --- |
| `env = simpy.Environment()` | `let m = simpulse.Model.new<Guest>()` | |
| `simpy.Environment(initial_time=5)` | `m.run_until(5.0)` | No parameter for it. This call before the first `m.spawn` moves the clock to 5. |
| `env.now` | `sim.now()`, `m.sim.now()` | The second one outside `step`. |
| `env.process(gen(env))`, `simpy.Process(env, gen(env))` | `m.spawn(Guest.Parent)`, `sim.spawn(mut born, Guest.Arriving { d: 2.0 })` | The first one before the run, the second one in a `step`. Both return the pid. As in SimPy, the new process does not run before the current step is over. Wakes with `Wake.Start`. |
| `env.run()` | `m.run()` | Then `let report = simpulse.Model.finish(move m)?`, which closes the processes and returns what was observed. |
| `env.run(until=20)` | `m.run_until(20.0)` | Events at exactly 20 do not happen, as in SimPy. It can be called again with a later time. The stop is at exactly that time. SimPy computes it from the delay, which can round up: `run(until=0.9)` after a run to 0.3 still executes an event at 0.9 there, and not here. |
| `raise simpy.core.StopSimulation(3)` in a process | `sim.fire(s, 3.0)` | No call in a step stops the run. Fire a signal, and run with `m.run_until_fired(s)`. |
| `env.run(until=proc)` | `m.run_until_ended(p)` | Stops when `p` has ended and every process that waits for its end has been woken; `m.sim.end_value(p)` has the value. SimPy returns earlier, before it resumes the processes that began to wait after `run` was called; the next run resumes them first, so the whole is the same. A process that waits in `sim.any_of` is woken after the stop, in both. If `p` never ends the run stops when nothing is left, where SimPy raises a `RuntimeError`: ask `m.sim.has_ended(p)`. |
| `env.run(until=event)` | `m.run_until_fired(s)` | The same for a signal; `m.sim.signal_value(s)` has the value. |
| `env.step()` | | No counterpart for a model. `Calendar`, the event list without processes, has `Calendar.step`. |
| `env.peek()` | | No counterpart for a model. `Calendar.peek` returns the next event or `.None`. |
| `env.schedule(event, priority, delay)` | `c.schedule(3.0, .Normal, 7, 0)?` | Only on a `Calendar` (`simpulse.Calendar.new<f64>()`): delay, priority, and two numbers of your own. |
| `env.active_process` | `pid` | A parameter of `step`. |
| `simpy.util.start_delayed(env, gen, d)` | `sim.hold(pid, d)` | No counterpart. Give the process a first state that holds. |
| `simpy.rt.RealtimeEnvironment` | | No counterpart. A run is as fast as it can be. |

## Timeouts and events

| SimPy | simpulse | Notes |
| --- | --- | --- |
| `yield env.timeout(d)`, `simpy.Timeout(env, d)` | `sim.hold(pid, d)` | Wakes with `Wake.Held`. A delay that is negative or infinite is `ModelError.BadDelay`. |
| `x = yield env.timeout(d, value=x)` | | No counterpart. Keep `x` in the state that waits. |
| A timeout nobody waits for any more | `sim.cancel(limit)` | SimPy cannot cancel a timeout: it still happens and moves the clock. So does a hold that is not cancelled. |
| `ev = env.event()`, `simpy.Event(env)` | `m.sim.add_signal()` | |
| `ev.succeed(3)` | `sim.fire(s, 3.0)` | The value has to be given. A second time is `ModelError.FiredTwice`. |
| `v = yield ev` | `sim.wait(s, pid)`, `.Signalled { value, .. }` | Wakes with `Wake.Signalled`. If the signal has been fired and told, `step` is called again at once. |
| `ev.triggered`, `ev.value` | `sim.signal_value(s)` | `.None` until it is fired. |
| `ev.processed` | `sim.happened(a)` | Takes the ticket of a wait. `false` for a request whose grant has not been told yet. `true` also for a wait that was given up. |
| One event that several processes yield, such as a shared `deadline = env.timeout(5)` | `sim.wait(s, pid)` | A ticket belongs to the process that asked for it, and the ticket of another process is `ModelError.NotYourTicket`. Only a signal can be shared: one process holds and fires it, the others wait for it. That is one event later than SimPy's timeout. |
| `ev.fail(exc)`, `ev.ok`, `ev.defused` | | No counterpart. Fire the signal with a value that means failure. |
| `ev.trigger(other)` | | No counterpart. A process that waits for the one and fires the other does it. |
| `ev.callbacks.append(f)`, `simpy.util.subscribe_at(ev)` | | No counterpart. Spawn a process that waits for the signal. |

## Processes and interrupts

| SimPy | simpulse | Notes |
| --- | --- | --- |
| `return 7` in a generator | `sim.end(pid, 7.0)` | In the last step; then return a state such as `Done`. |
| `v = yield proc` | `sim.await_end(child, pid)`, `.Ended { value, .. }` | Wakes with `Wake.Ended`, at once if it has ended already. |
| `v = yield env.process(gen(env))` | `let child = sim.spawn(mut born, Guest.Arriving { d: 2.0 })` | Then `sim.await_end`, as above. |
| `proc.is_alive` | `!sim.has_ended(child)` | |
| `proc.value` | `sim.end_value(child)` | `.None` until it has ended. |
| `proc.target`, `proc.name` | | No counterpart. The state says what the process waits for. |
| An exception that leaves the generator | | No counterpart. End with a value that means failure. |
| `proc.interrupt(cause)` | `sim.interrupt(target, 1.0)` | Takes the pid of the other process. The cause has to be given. Interrupting a process that has ended is `ModelError.EndedProcess`. |
| An interrupt that the generator does not catch | | No counterpart. In SimPy the process fails and the run ends with the exception. A step that ignores `Wake.Interrupted` is not woken again by what it waited for, except by a request, and nothing reports it. |
| `except simpy.Interrupt as i:` and `i.cause` | `if wake is .Interrupted { cause, .. }` | In the arm of the state that waited. A hold no longer wakes the process then. A request still does, so give it up with `sim.leave`. A get takes an item without waking it, so go back to it with `sim.rejoin(job)` or give it up with `sim.cancel(job)`. |
| `yield` the same event again after an interrupt | `sim.rejoin(t)` | `false` if it has happened in the meantime; then go on in this step. |

## Conditions

| SimPy | simpulse | Notes |
| --- | --- | --- |
| `yield a \| b`, `env.any_of([a, b])`, `AnyOf(env, [a, b])` | `sim.any_of(pid, [ask, limit])` | Takes tickets. Wakes with `Wake.Met`. As in SimPy, nothing is cancelled. |
| `yield a & b`, `env.all_of([a, b])`, `AllOf(env, [a, b])` | `sim.all_of(pid, [a, b])` | Wakes with `Wake.Met`. |
| `yield (a & b) \| c` | `let both = sim.all_of(pid, [a, b])`, `sim.any_of(pid, [both, c])` | |
| `ev in result` | `sim.happened(a)` | The answer of the moment of the call: ask in the step that is woken with `Wake.Met`, and keep the answer in the state if it is needed later. |
| `req in result` | `sim.collect_for(ask)` | `.Some(unit)` or `.None`. |
| `result[get]` of a store | `sim.collect_item(got)` | `.Some(item)` or `.None`. |
| `result.values()`, `result.todict()` | | No counterpart. Ask for each ticket. |
| `Condition(env, evaluate, events)` with a function of your own | | No counterpart. Wait without a condition: each wait wakes the process, which counts them in its state. |

## Resources

| SimPy | simpulse | Notes |
| --- | --- | --- |
| `simpy.Resource(env, capacity=1)` | `m.sim.add_resource(1)` | The capacity has to be given. |
| `req = r.request()`, `yield req` | `sim.request(r, pid)`, `match sim.collect()` | Wakes with `Wake.Granted`, also if a unit is free at once. Then `sim.collect` hands over the `Unit`. |
| `r.release(req)`, or the end of a `with` block | `sim.release(move unit)` | |
| `yield r.release(req)` | `sim.release(move unit)` | `sim.release` returns nothing to wait on. Leave the `yield` out and carry on with the next line of the same `step` call. |
| `r.release(req)` by another process | | No counterpart. The `Unit` belongs to the process that collected it and can move only into a process that this one spawns. Tell the holder to release it, with a signal or an interrupt. |
| `req.cancel()` | `sim.cancel(ask)` | `false` if the unit has been granted by then; it still comes and has to be collected. |
| The end of a `with` block without the unit | `sim.leave(ask)` | Right in every state before the unit is collected. |
| `r.count` | `sim.in_use(r)` | |
| `len(r.queue)` | `sim.queue_len(r)` | |
| `r.capacity` | `sim.capacity(r)` | |
| `r.users`, `r.queue` as lists | | No counterpart. `sim.in_use(r)` and `sim.queue_len(r)` count them. |
| `simpy.PriorityResource(env, 1)` | `m.sim.add_priority_resource(1)` | Requests of equal priority are served in the order in which they were made. |
| `r.request(priority=2)` | `sim.request_with(r, pid, priority, preempt)` | Priorities are `i64`, smaller first, as in SimPy, which also takes floats and tuples: scale a due date to a whole number. `preempt` has to be given; SimPy's default is `true`. |
| `simpy.PreemptiveResource(env, 1)` | `m.sim.add_preemptive_resource(1)` | |
| `except simpy.Interrupt as i:` with `Preempted` as the cause; `i.cause.by`, `i.cause.usage_since` | `if wake is .Preempted { by, since, .. }` | A wake of its own, `Wake.Preempted`. `by` is a pid. The victim still has its `Unit` and releases it, which frees nothing. |

## Containers and stores

| SimPy | simpulse | Notes |
| --- | --- | --- |
| `simpy.Container(env, capacity=100, init=50)` | `m.sim.add_container(100.0, 50.0)` | SimPy's defaults are `std.f64.INFINITY` and `0.0`. |
| `yield c.put(45)` | `sim.fill(c, 45.0, pid)` | Wakes with `Wake.Filled`. |
| `yield c.get(30)` | `sim.draw(c, 30.0, pid)` | Wakes with `Wake.Drawn`. |
| `c.level` | `sim.level(c)` | |
| `c.capacity` | `sim.container_capacity(c)` | |
| `simpy.Store(env, capacity=5)` | `m.sim.add_store(5)`, `m.sim.add_store(std.u64.MAX)` | The second one is SimPy's default, no limit. |
| `yield s.put(item)` | `sim.put(s, first, pid)` | Wakes with `Wake.Stored`. An item is `simpulse.Item { key: 9.0, handle: 1 }`: `handle` is for you, for example an index into a table. |
| `yield s.put(item)` into a full store | `sim.put(rack, simpulse.Item { key, handle: pid }, pid)` | The same call. The process waits for room and keeps each `Unit` that it has, so a machine stands blocked. Puts that wait enter in the order of the calls, in a priority store too, as in SimPy. [The porting guide](porting-from-simpy.md#a-buffer-that-blocks-the-machine-before-it) has the whole pattern. |
| Some go ahead of others into a full store | `sim.request_with(r, pid, priority, preempt)` | A put has no priority, in SimPy neither. Make the places a priority resource and ask for one, as [examples/flow_line](../examples/flow_line/) does. |
| `item = yield s.get()` | `sim.get(s, pid)`, `.Got { item, .. }` | Wakes with `Wake.Got`. |
| `put.cancel()`, `get.cancel()`, or the end of a `with` block | `sim.cancel(got)` | `false` if it has been served. |
| `len(s.items)` | `sim.stored(s)` | |
| `s.capacity` | `sim.store_capacity(s)` | `std.u64.MAX` for a store without a limit. |
| `s.items.append(item)` before the run, `heapq.heappush(s.items, item)` for a `PriorityStore` | `m.sim.stock(s, item)` | Puts the item in without a process. A priority store puts it in its order. A full store is `ModelError.FullStore`, and a process that waits for an item gets it; SimPy's list checks neither. |
| `s.items` as a list, `put_queue`, `get_queue` | | No counterpart. |
| `simpy.FilterStore(env, 5)` | `m.sim.add_filter_store(5)` | |
| `s.get(lambda item: ...)` | `sim.get_where(s, filter, pid)` | The filter is `simpulse.Filter.KeyIs { key: 4.0 }`, `simpulse.Filter.KeyBetween { low: 3.0, high: 5.0 }`, `simpulse.Filter.HandleIs { handle: 2 }` or `simpulse.Filter.Any`. There are no functions as filters. |
| `simpy.PriorityStore(env, 5)` | `m.sim.add_priority_store(5)` | The smallest `key` leaves first. Equal keys leave in SimPy's order, which is not that of arrival. |
| Rush items first, each class in the order of arrival | `if urgent { n.to_f64() - 1.0e12 } else { n.to_f64() }` | The key of item number `n`. With 0 and 1 as keys each class would be shuffled. |
| `simpy.PriorityItem(4, item)` | `simpulse.Item { key: 4.0, handle: 2 }` | |

## What SimPy leaves to the user

| SimPy with Python | simpulse | Notes |
| --- | --- | --- |
| `random.seed(42)` | `simpulse.RngState.new(1, 2, 3, 4, 5, 6)?`, `simpulse.RngState.default()` | Six numbers. The default seed is fixed, so a run can be repeated. |
| One `random` for everything | `simpulse.RngStream.nth(seed, 0)` | One stream for each source of randomness, with a number of its own. Streams are values: keep each in the state that draws from it. |
| `random.random()` | `stream.next()` | |
| `random.expovariate(1 / 4)` | `simpulse.Dist.exponential(4.0)?` | Takes the mean, not the rate. Draw with `stream.draw(dist)`. |
| `random.uniform(2, 5)`, `random.normalvariate(10, 2)` | `simpulse.Dist.uniform(2.0, 5.0)?`, `simpulse.Dist.normal(10.0, 2.0)?` | |
| `random.triangular(1, 6, 2)` | `simpulse.Dist.triangular(1.0, 2.0, 6.0)?` | Low, mode, high. Python has the mode last. |
| `random.lognormvariate(0, 0.5)`, `random.gammavariate(2, 3)` | `simpulse.Dist.lognormal(0.0, 0.5)?`, `simpulse.Dist.gamma(2.0, 3.0)?` | |
| A lognormal time with the mean `mean` and the standard deviation `deviation` | `let variance = std.f64.ln(1.0 + (deviation / mean) * (deviation / mean))`, `simpulse.Dist.lognormal(std.f64.ln(mean) - variance / 2.0, std.f64.sqrt(variance))?` | The row above takes the mean and the deviation of the logarithm, as Python does. |
| `float('inf')` as a time that never comes | `simpulse.Dist.constant(1.0e12)?` | Infinity is refused. Take a constant longer than any run. |
| `random.weibullvariate(3, 1.5)` | `simpulse.Dist.weibull(1.5, 3.0)?` | Shape, scale. Python has the scale first. |
| `random.choices(values, weights)` | `simpulse.Dist.discrete([1.0, 2.0], [0.7, 0.3])?` | |
| `random.betavariate`, `paretovariate`, `vonmisesvariate`, `randint`, `shuffle`, `sample` | | No counterpart. `simpulse.Dist.discrete` takes whole numbers with their weights, `simpulse.Dist.empirical` a sample of your own, and `stream.next()` gives a number between 0 and 1 for a formula of your own. |
| A loop over seeds | `simpulse.replicate(20) { r => mean_wait(2, gap, service, r)? }?` | One number for each replication. `r` counts from 0; move each stream with `reset_to_substream(r)`, as the README's model does. |
| Mean and interval by `numpy` or `scipy` | `a.estimate(0.95)?` | An `Estimate` with `mean`, `half_width`, `e.low()` and `e.high()`, from Student's t. |
| Two systems on the same seeds | `simpulse.compare_paired(a.values, b.values, 0.95)?` | The interval of the difference. |
| Several measures, a warm-up | `simpulse.Experiment { replications: 30, warm_up: 200.0, stop_time: 5200.0, seed: simpulse.RngState.default() }` | See [experiments.md](experiments.md). |
| `multiprocessing` over seeds | `experiment.run_parallel(4) { r => try one_day(r, gap, service) }?` | Same results, bit for bit, as `experiment.run`. |
| `waits.append(env.now - arrived)` | `sim.observe(pid, sim.now())` | A key of your choice and a value; the time is noted too. After the run, `report.observations` has them all. |
| `statistics.mean(waits)` | `report.tally(0, 0.0).mean()` | The key, and the time before which nothing counts. |
| A queue length averaged over time | `report.time_weighted(0, 0.0, 0.0)?.mean()` | The key, the level at time 0, and the end of the warm-up. Observe the level each time it changes. |
| A log of all events, by patching `env.step` | `m.sim.trace.start()`, `report.trace` | A line for each wake. |
| `print` in a process | | No counterpart. Observe, and print after the run. While looking for a mistake, `dbg(sim.now())` prints the line and the value to the error stream in a dev build. |
| A list that all processes read | `m.sim.add_series([2.5, 1.5])`, `sim.series_value(s, i)` | |
| A counter that belongs to one machine | `sim.put(press, simpulse.Item { key: 0.0, handle: strokes }, pid)` | The machine is a store with one item, which carries the counter. See [Model data](porting-from-simpy.md#model-data). |
| A variable that all processes change | `m.sim.add_series([50.0])`, `sim.series_value(s, 0)`, `sim.set_series_value(s, 0, left)` | A series of one number, or of one number for each movie or machine. The values are `f64`. See [Model data](porting-from-simpy.md#model-data). |
| A subclass of `Resource` or `Store`, a patched `request` | | No counterpart. |

## A longer example: customers who give up

`yield req | env.timeout(patience)`, with everything that belongs to it:

<!-- part of: docs/code/patience_tests.blood -->
```blood
linear enum Customer {
    Arriving { clerks: simpulse.ResourceId, patience: f64, service: f64 },
    Waiting { ask: simpulse.Ticket, limit: simpulse.Ticket, service: f64 },
    Served { unit: simpulse.Unit },
    Done,
}

impl simpulse.Process for Customer {
    fn step(move c: Customer, wake: simpulse.Wake, pid: u64, mut sim: simpulse.Sim, mut born: Vec<Customer>) -> Customer {
        match move c {
            .Arriving { clerks, patience, service } => {
                let ask = sim.request(clerks, pid)
                let limit = sim.hold(pid, patience)
                sim.any_of(pid, [ask, limit])
                Customer.Waiting { ask, limit, service }
            }
            .Waiting { ask, limit, service } => match sim.collect_for(ask) {
                .Some(unit) => {
                    sim.cancel(limit)
                    sim.observe(pid, sim.now())
                    sim.hold(pid, service)
                    Customer.Served { unit }
                }
                .None => {
                    sim.leave(ask)
                    sim.end(pid, 0.0)
                    Customer.Done
                }
            },
            .Served { unit } => {
                sim.release(move unit)
                sim.end(pid, 0.0)
                Customer.Done
            }
            .Done => Customer.Done
        }
    }

    fn close(move c: Customer, pid: u64, mut sim: simpulse.Sim) {
        match move c {
            .Served { unit } => sim.release(move unit),
            .Arriving { .. } => {}
            .Waiting { .. } => {}
            .Done => {}
        }
    }
}
```

`any_of` cancels nothing, as in SimPy, so the process gives up what it no longer wants. Without `sim.cancel(limit)` the time limit would still end and move the clock, as an abandoned timeout does in SimPy. Two waits that are not in a condition behave differently: each of them wakes the process. [renege_tests.blood](../src/renege_tests.blood) has customers who give up without a condition, and [machine_tests.blood](../src/machine_tests.blood) a machine that breaks down, with interrupts. [The porting guide](porting-from-simpy.md#a-machine-that-breaks-down) has a recipe for machines that break down, and [examples/job_shop](../examples/job_shop/) a whole shop of them.
