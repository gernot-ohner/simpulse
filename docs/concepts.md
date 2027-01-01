# Concepts

What a model is made of, for readers who have seen [the first model](../README.md#a-first-model) and want to know why it looks as it does. [The SimPy table](simpy-to-simpulse.md) lists the calls.

## Processes and resources

A process is a value of the model's own type, usually an enum with one variant per waiting point. It implements the `Process` trait: `step` takes the state and returns the next one, and `close` consumes a process when the model is finished. [The first model](../README.md#a-first-model) shows one.

- `Model<P>` owns the simulation state (`Sim`) and the processes. `Model.run`, `Model.run_until`, `Model.run_until_ended` and `Model.run_until_fired` execute wakes, and `Model.finish` closes every process and returns a `Report`.
- A process asks to be woken with `sim.hold`, `sim.request` or one of the calls in [the table](simpy-to-simpulse.md). A granted request is always an event: the process is woken and takes its unit with `sim.collect()`. A release is an event too, as in SimPy: the next in line is granted when it is processed.
- Every call that waits returns a `Ticket`, and the wake that ends the wait carries the same ticket. An interrupt and a preemption are not answers to a wait and carry none.
- A process can wait for several things at once and compare tickets to see which one happened. `sim.cancel` gives a wait up, and `sim.leave` gives a request up in any state. Do so with every wait that is no longer wanted: an old time limit that is still running, and is not part of a condition, wakes the process in a later state.
- Inside a step, the pid that a waiting call takes must be that of the running process. Another one is a model error.
- A `Unit` is linear, so a process that drops one does not compile.
- Nothing on a `Model` or a `Sim` fails except `Model.finish`, which reports the first model error.
- `in_use`, `queue_len`, `level`, `stored`, the three capacities, `series_len`, `series_value`, `has_ended` and `end_value` take the simulation state as `mut`, because a resource, container, store, series or process that the model does not have is a model error.
- The index in a `ResourceId`, `ContainerId` or `StoreId` is private. `r.number()` gives the number of a resource, for a table in a series for example, and `sim.resource_at(n)` is the way back. `container_at` and `store_at` do the same for the other two.
- Time is `f64` in the process layer. Integer ticks exist only in `Calendar<T>`.
- Keep lists out of process states. When Blood 0.0.30 takes such a state apart with `match move`, it copies every owned field except the one bound last in the pattern, which makes a run quadratic. `sim.add_series` stores lists of numbers in the simulation state instead. `spike/copies` has the smallest case.

[Section 3.5 of the spec](spec.md#35-resources) has the whole process, the reasons for these rules and the list of model errors.

## The kernel

Below the processes is an event list that can be used by itself. This program schedules three events out of order and gets them back in time order:

<!-- code: docs/code/calendar.blood as app -->
```blood
namespace app

pub fn order() -> str fails { simpulse.BadDelay } {
    let c: simpulse.Calendar<f64> = simpulse.Calendar.new()
    c.schedule(3.0, .Normal, 0, 30)?
    c.schedule(1.0, .Normal, 0, 10)?
    c.schedule(2.0, .Normal, 0, 20)?
    let out = ""
    loop {
        match c.step() {
            .Event(e) => { out.push("${e.time}:${e.tag} ") }
            .Stopped => { break }
            .Empty => { break }
        }
    }
    out
}

pub fn main() needs { std.sys.Stdio } fails { std.sys.IoError, simpulse.BadDelay } {
    std.sys.Stdio.write_out(order()?)?
    std.sys.Stdio.write_out("\n")?
}
```

It prints:

<!-- output of: shop.calendar.main -->
```
1.0:10 2.0:20 3.0:30
```

Events can be cancelled, and traced:

```
let c = simpulse.Calendar.new<f64>()
c.trace.start()
let a = c.schedule(2.5, .Normal, 7, 0)?   // delay, priority, target, tag
c.schedule(1.0, .Normal, 8, 0)?
c.cancel(a)
match c.step() {
    // e.time == 1.0 and e.target == 8
    .Event(e) => {}
    .Stopped => {}
    .Empty => {}
}
```

- `Calendar<T>` is generic over its time type: `f64`, or `i64` for integer ticks.
- Events execute in order of time, then priority (urgent before normal), then scheduling order.
- `cancel` is lazy. `stop_at`, `run`, `run_until` and `run_until_event` end a run the way SimPy's `run(until=...)` does.
- `c.trace.text()` gives the canonical trace, one line per executed event.
- `Reference<T>` is a second, deliberately naive implementation with the same functions. The tests require the two to agree on every random script.
