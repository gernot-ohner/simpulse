# Porting a SimPy model to simpulse

For readers who know SimPy and no Blood. Everything here comes from porting the seven examples of the SimPy 4.1.2 documentation to simpulse; the ports are in `examples/`. Each prints the same lines as its original, for the published seed and for 200 more. (Event Latency draws nothing; there it is 200 horizons.) What was not tried is not described, or is marked as such.

simpulse is at version 0.1.0 and Blood is pre-alpha (0.0.28). Names can change.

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

Three things have no counterpart in the Python version:

- `pid` is the number of the running process. Every call that makes it wait takes it.
- `born` receives the processes that this one creates with `sim.spawn`.
- `close` is called for each process when the model is finished. A process that holds a unit gives it back there.

All processes of a model are variants of one enum. SimPy's `source` and `customer` are two functions; in simpulse they are two groups of variants.

## Recipes

| SimPy | simpulse | Used in |
| --- | --- | --- |
| `yield env.timeout(d)` | `sim.hold(pid, d)` and return the next state | [bank.blood:34](../examples/bank_renege/bank.blood#L34) |
| `env.process(f(..))` | `sim.spawn(mut born, State)` in a step, `m.spawn(State)` before the run. Both return the pid | [bank.blood:33](../examples/bank_renege/bank.blood#L33), [shop.blood:136](../examples/machine_shop/shop.blood#L136) |
| `with res.request() as req: yield req` | `sim.request(r, pid)`; when woken, `sim.collect()` gives the unit; `sim.release(move unit)` where the `with` block ends | [carwash.blood:45](../examples/carwash/carwash.blood#L45), [carwash.blood:48](../examples/carwash/carwash.blood#L48), [carwash.blood:59](../examples/carwash/carwash.blood#L59) |
| `yield req \| env.timeout(p)` | `sim.any_of(pid, [request, patience])` with the tickets that `sim.request` and `sim.hold` returned | [bank.blood:41](../examples/bank_renege/bank.blood#L41) |
| `if req in results` | `sim.collect_for(request)`: `.Some(unit)` or `.None` | [bank.blood:46](../examples/bank_renege/bank.blood#L46) |
| leaving the `with` block without the unit | `sim.leave(request)` | [bank.blood:54](../examples/bank_renege/bank.blood#L54) |
| `yield env.process(f(..))` | `let p = sim.spawn(..)`, then `sim.await_end(p, pid)`; the other process calls `sim.end(pid, value)` in its last step | [carwash.blood:52](../examples/carwash/carwash.blood#L52), [carwash.blood:68](../examples/carwash/carwash.blood#L68) |
| `e = env.event()` | `m.sim.add_signal()` | [theater.blood:105](../examples/movie_renege/theater.blood#L105) |
| `e.succeed()` | `sim.fire(s, value)`; the value is a number and has to be given | [theater.blood:71](../examples/movie_renege/theater.blood#L71) |
| `yield req \| e` | `sim.any_of(pid, [sim.request(..), sim.wait(s, pid)])` | [theater.blood:53](../examples/movie_renege/theater.blood#L53) |
| `p.interrupt()` | `sim.interrupt(p, cause)`; the cause is a number and has to be given | [shop.blood:88](../examples/machine_shop/shop.blood#L88) |
| `except simpy.Interrupt` around a `yield` | `if wake is .Interrupted { .. }` in the arm of that `yield` | [shop.blood:66](../examples/machine_shop/shop.blood#L66) |
| `except simpy.Interrupt` of a preempted user | `if wake is .Preempted { .. }`: a wake of its own | [shop.blood:106](../examples/machine_shop/shop.blood#L106) |
| `PreemptiveResource(env, n)`, `request(priority=1)` | `m.sim.add_preemptive_resource(n)`, `sim.request_with(r, pid, 1, true)` | [shop.blood:133](../examples/machine_shop/shop.blood#L133), [shop.blood:68](../examples/machine_shop/shop.blood#L68) |
| `Container(env, capacity, init=level)` | `m.sim.add_container(capacity, level)` | [station.blood:125](../examples/gas_station/station.blood#L125) |
| `yield c.get(x)`, `yield c.put(x)` | `sim.draw(c, x, pid)`, `sim.fill(c, x, pid)` | [station.blood:60](../examples/gas_station/station.blood#L60), [station.blood:95](../examples/gas_station/station.blood#L95) |
| `c.level`, `c.capacity` | `sim.level(c)`; the model has to remember the capacity | [station.blood:75](../examples/gas_station/station.blood#L75) |
| `Store(env)` | `m.sim.add_store(std.u64.MAX)` | [cable.blood:52](../examples/event_latency/cable.blood#L52) |
| `yield s.put(x)`, `x = yield s.get()` | `sim.put(s, item, pid)`, `sim.get(s, pid)`; the wake `.Got { item, .. }` has the item | [cable.blood:33](../examples/event_latency/cable.blood#L33), [cable.blood:38](../examples/event_latency/cable.blood#L38) |
| `env.now` | `sim.now()` | [bank.blood:45](../examples/bank_renege/bank.blood#L45) |
| `env.run()`, `env.run(until=t)` | `m.run()`, `m.run_until(t)`. Events at exactly `t` do not happen, as in SimPy | [bank.blood:85](../examples/bank_renege/bank.blood#L85), [carwash.blood:94](../examples/carwash/carwash.blood#L94) |
| constants of the module | `const`, or a struct that each state carries | [bank.blood:7](../examples/bank_renege/bank.blood#L7) |
| variables of the module, attributes of shared objects | no direct form; see "Model data" | [theater.blood:69](../examples/movie_renege/theater.blood#L69) |
| `print` in a process | `sim.observe(key, value)`, and print after the run | [bank.blood:38](../examples/bank_renege/bank.blood#L38), [bank.blood:96](../examples/bank_renege/bank.blood#L96) |

## Pitfalls

### Model data

A SimPy model keeps its data in module-level variables, dictionaries or objects, and every process can change them. simpulse has no place for such data. A process state belongs to one process. `sim.add_series` holds numbers that all processes can read, but nobody can change them.

Two of the seven examples need shared variables: the number of tickets left in Movie Renege and the flag `broken` in Machine Shop. Reading random draws from a tape needs one too. The ports use a workaround, [board.blood](../examples/porting/board.blood): the first entries of `sim.observations`, a list that a model can write to, serve as variables. This works, but the list was not made for it, the values are all doubles, and code that reads the observations has to skip those entries.

Data that never changes belongs in constants or in a small struct of ids that each state carries, such as `Bank` or `Shop`.

### States hold small values only

In Blood 0.0.28, `match move` moves only the last binding of a pattern and copies the other owned ones. A list or a text in a state is therefore copied each time the process is woken. The ports avoid this: their states hold numbers, ids, tickets and units, and lists are given to `sim.add_series`. For the measurement see `spike/copies`.

### Printing

`step` cannot print. The compiler refuses it, because the trait gives a process no access to the console. A port notes what happened with `sim.observe`, which adds the time, and prints when the run is over. An observation is a key and one number, so the ports pack the kind of line and the number of the customer into the key.

The lines come out only if the run succeeds. If the model makes an error, `Model.finish` fails and the observations are lost with it.

Python's `f'{x:.4f}'` is `std.text.fmt_f64_fixed_ties_even(x, 4)`, and widths have to be padded by hand ([format.blood](../examples/porting/format.blood)). On 400,000 values, with 1 to 4 decimals, the two gave the same text. The function without `ties_even` was not compared.

### When random draws happen

To give the same results as the original, a port must make its draws in the same order. A SimPy process draws while its generator runs, so the order of the draws is the order of the steps, and of the lines within a step.

- Put each draw in the arm that has the code around it in Python. The time a customer needs at the counter is drawn when the counter is granted, not on arrival; a customer who gives up never draws it.
- `env.process(..)` and `sim.spawn(..)` do not run the new process at once. In `source`, the time to the next customer is drawn before the new customer draws its patience, although the line stands below the call.
- A draw in the argument of a `yield`, as in `yield env.timeout(random.expovariate(..))`, happens before the wait. It belongs to the arm that calls `sim.hold`, not to the arm that is woken.

The ports read draws that the original recorded, and fail if any are left over. For Movie Renege and Machine Shop, which print only a summary, that check says more than the output.

### Every wake comes to the current state

A SimPy process hears only of the event that it yields. A simpulse process is woken for everything it asked for, in whatever state it is then. Three cases:

- **Two waits without a condition.** If a process asks for a unit and a hold, and does not combine them with `any_of`, the hold still wakes it after the unit has come. In Bank Renege without `any_of`, a customer who was to be served until 5 left at 2, when the patience ended. Use `any_of`, or cancel the other wait.
- **An operation nobody waits for.** `store.put(x)` without `yield` is common in SimPy. In simpulse the process gets a `Stored` wake for it all the same. The generator of Process Communication has to ignore that wake ([pipes.blood](../examples/process_communication/pipes.blood)); without the test it sent messages at the wrong times. A process that ends in the same step, with `sim.end`, does not hear of it.
- **The first step.** `Wake.Start` calls the same `step`. A process that loops, such as a source, has to tell the start from the end of a hold, or needs a variant of its own for the start.

### A unit must be given back

A `Unit` cannot be dropped or copied. If an arm forgets it, the program does not compile. The message names the whole `match`, not the arm, so look for the arm that ends without `release` or without putting the unit into the next state. `close` has to give it back too.

After a preemption the process still has the `Unit` and has to release it, although that frees nothing.

The reverse also exists: if a process is granted a unit and does not collect it in that step, the run ends with `UncollectedGrant`.

An enum in which no variant holds a unit cannot be a `linear enum`: the compiler refuses the `match` with the same message about a value that is not consumed. Declare it `@derive(Copy)` and write `match a` ([cable.blood](../examples/event_latency/cable.blood)).

### `leave` and `cancel`

`sim.leave(request)` is what the end of a `with` block does. It is right as long as the unit has not been collected; after that, use `sim.release`. `sim.cancel(request)` is SimPy's `req.cancel()`: if the unit has been granted at the same moment, it returns `false`, and the unit still comes.

For a port of a `with` block use `leave`. In Bank Renege and Movie Renege, `cancel` gave the same output for 30 seeds, because it takes a grant and the end of the patience at exactly the same time to tell them apart. A test that passes does not show that `cancel` is right.

A call that gives nothing up at all shows at once: Bank Renege stopped with a model error.

### Processes that somebody waits for must call `sim.end`

A generator ends when it returns. A state machine ends when it calls `sim.end`. Returning a last state such as `Gone` is not enough: without `sim.end` in the washing process, the cars of Carwash waited for ever, and simpulse reported no error. A process that nobody waits for or interrupts can do without the call.

### Do not merge processes

In Carwash the car could hold for five minutes itself, without a washing process. The times would be the same and the order of the lines would not: a process that ends makes an event, and other processes run before the one that waits for it. If the order of events at equal times matters, keep the processes of the original.

### Errors come at the end

No call on `Sim` fails. The first mistake ends the run and comes out of `Model.finish`. A program that does not catch it prints `blood failure: simpulse.ModelError` and not which error it was. While porting, print `m.sim.failure()` after the run.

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

- **Variables that all processes share**, except through the workaround above.
- **Output during the run.**
- **Objects as messages.** An item of a store is a number and an index. The messages of the two store examples depend only on the time at which they were sent, so the time is the item. Text cannot be sent. Several numbers could go into a series that the sender adds with `sim.add_series`, with its index as the item; this was not tried.
- **Lists in the shared data.** Movie Renege has a dictionary of events. The port adds the three signals one after the other and computes their ids from the first one.

From section 6 of [m3-design.md](m3-design.md), not met in the examples:

- events that fail, and processes that raise an exception;
- one ticket in two conditions, as in `(a & b) | (a & c)`;
- `run(until=event)`;
- causes of interrupts and values of signals that are not numbers;
- filters of a `FilterStore` that look at several attributes.

Two of the originals can stop with a Python exception where the port goes on. Movie Renege raises a `TypeError` if a movie is not sold out, because its test `if theater.sold_out[movie]` is always true; the port leaves the movie out. Machine Shop does not catch an interrupt that comes while it yields the request, which needs two events at the same time; the port asks again. Neither case came up in the comparisons.

## The examples in numbers

`compare.sh` in each directory runs both sides on the same draws and compares the output byte by byte. Each of the 200 seeds, 1001 to 1200, was run at two sizes.

| Example | Sizes | Result | Lines compared |
| --- | --- | --- | --- |
| Bank Renege | 5 and 200 customers | `seeds=200 differ=0` | 102678 |
| Carwash | 20 and 1000 minutes | `seeds=200 differ=0` | 122398 |
| Gas Station Refueling | 1000 and 50000 seconds | `seeds=200 differ=0` | 146983 |
| Movie Renege | 120 and 240 minutes | `seeds=200 differ=0` | 2800 |
| Machine Shop | 4 and 12 weeks | `seeds=200 differ=0` | 4800 |
| Process Communication | 100 and 2000 time units | `seeds=200 differ=0` | 159574 |
| Event Latency | horizons 1 to 200, and ten times each; there are no seeds, as it draws nothing | `seeds=200 differ=0` | 43516 |

Lines of code, without blank lines, comments and docstrings. The original is counted as published. The port is the file with the model and `main.blood`. The ports share another 50 lines in `examples/porting`: the tape, the board and the number formats.

| Example | SimPy | simpulse |
| --- | --- | --- |
| Bank Renege | 33 | 99 |
| Carwash | 38 | 108 |
| Gas Station Refueling | 46 | 142 |
| Movie Renege | 60 | 113 |
| Machine Shop | 70 | 133 |
| Process Communication | 50 | 87 |
| Event Latency | 28 | 59 |

Run time in seconds of the whole program, three runs each. The SimPy side draws from `random` and records nothing; the simpulse side reads the draws from a file, which is part of its time. Both sides wrote their output to a pipe, and it was the same. The machine was busy with other work (load average falling from 38 to 12), so the numbers show an order of magnitude and no more. At the small sizes the SimPy time is mostly the start of Python.

| Example | Size | SimPy | simpulse |
| --- | --- | --- | --- |
| Bank Renege | 500 customers | 0.06, 0.06, 0.06 | 0.004, 0.003, 0.003 |
| Bank Renege | 200,000 customers | 2.12, 2.10, 2.12 | 0.176, 0.180, 0.177 |
| Carwash | 2,000 minutes | 0.05, 0.05, 0.05 | 0.003, 0.004, 0.003 |
| Carwash | 1,000,000 minutes | 1.50, 1.52, 1.66 | 0.153, 0.155, 0.161 |
| Gas Station Refueling | 100,000 seconds | 0.06, 0.06, 0.07 | 0.007, 0.004, 0.004 |
| Gas Station Refueling | 10,000,000 seconds | 1.18, 1.18, 1.19 | 0.086, 0.088, 0.088 |
| Movie Renege | 12,000 minutes | 0.08, 0.08, 0.08 | 0.007, 0.007, 0.007 |
| Movie Renege | 12,000 minutes, 5000 tickets | 0.18, 0.18, 0.18 | 0.010, 0.010, 0.010 |
| Machine Shop | 400 weeks | 4.98, 5.08, 5.55 | 0.446, 0.452, 0.454 |
| Process Communication | 10,000 time units | 0.07, 0.07, 0.07 | 0.005, 0.005, 0.005 |
| Process Communication | 1,000,000 time units | 2.17, 2.17, 2.14 | 0.153, 0.155, 0.155 |
| Event Latency | 10,000 time units | 0.06, 0.06, 0.06 | 0.004, 0.004, 0.005 |
| Event Latency | 1,000,000 time units | 1.27, 1.27, 1.40 | 0.096, 0.096, 0.123 |

The last line for Movie Renege has 5000 tickets for each movie instead of 50, on both sides. With a longer horizon alone, nothing happens after the movies are sold out except arrivals that leave at once.
