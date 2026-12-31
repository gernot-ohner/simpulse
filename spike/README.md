# M0 feasibility spike

Small experiments that back the statements the [spec](../docs/spec.md) marks "verified". They are evidence, not library code, and nothing here is part of the `simpulse` package.

Run all of them from the repository root:

```
spike/run.sh
```

The script needs `blood` on the `PATH` (or `BLOOD=/path/to/blood`) and the SimPy environment described in the top-level README. It takes under a minute and ends with `all spike checks passed`.

## What is here

| Path | What it shows |
| --- | --- |
| `tasks/` | A Blood package about the task system: what draft 0.1 of the spec wanted to build on |
| `process/` | A Blood package with the state-machine design that replaced it |
| `services/` | A Blood package about where state lives and what a test may touch |
| `refused/` | Four programs the compiler must reject, each with the diagnostic it must give |
| `simpy/` | Checks of SimPy 4.1 itself, and the prototype's queue written in SimPy |

## Findings

Measured on 30 December 2026 with Blood 0.0.28, SimPy 4.1.2 and Python 3.11.5 on an Apple M1 Pro (8 cores).

### Tasks cannot carry simulated time in compiled code (OPEN-1)

- `tasks/order_tests.blood`: three tasks that sleep 3, 1 and 2 simulated seconds wake in the order 2, 3, 1 under `blood test --engine vm`.
- `blood run tasks_spike.main -- native`: the same code in a compiled binary wakes them in fork order with the clock at zero, and takes six seconds of wall time.
- `tasks/layers.blood`: a package may provide its own `std.sys.Clock` layer and may wrap `std.tasks.Tasks`.
- `refused/fork_layer.blood.txt`: a package may not implement `fork`.
- `tasks/limits_tests.blood`: the VM runs 100 processes making 100 holds each, and 2,000 making 5 each. It refuses 100 making 300 each (a 64 MiB byte cap) and 4,000 making 2 each (a depth limit). Those two tests are marked `@skip`; the script removes the mark in a temporary copy.

### `match move` copies every owned binding but the last (section 3.5)

Found while building M2, not part of M0.

- `copies/copies.blood`: a linear enum with a list and a counter, taken apart and rebuilt 1,000 times. With the pattern `{ count, list }` nothing is copied. With `{ list, count }` the list is copied on every step.
- `copies/copies_tests.blood`: both run under `@budget(max_buffer_copies: 0)`. The first passes. The second traps with `buffer_copy_budget_exceeded` and is marked `@skip`; the script removes the mark and expects the trap.
- Measured with `blood profile --alloc` on scratch variants that are not in the repository: the same pattern on an enum with nothing linear in it copies nothing; a `str`, a `Map`, a `Box` and the `Vec` inside a linear struct are copied the same way; a nested pattern copies even the last binding; string copies are not counted by `max_buffer_copies`.

### The library runs as WebAssembly in a browser (M5)

Found while building M2, not part of M0, and not run by `spike/run.sh`: the build needs `wasm-ld` from LLVM 21 or later, which CI does not have.

- `wasm/package.blood.txt` and `wasm/exports.blood.txt`: a package `web` that depends on the example and exports four functions running the queue model for n customers. They are kept as text, because a package that depends on `queue` stops `blood build queue.main` from working in the same workspace ("a non-root package's `main` cannot carry `needs` as a binary entry").
- Built in a copy of the workspace with `BLOOD_WASM_LD=<path to wasm-ld 21> blood build web --target wasm32-unknown-unknown --emit cdylib -o bank.wasm`. The library and the example were not changed.
- The file is 39,601 bytes (16,441 gzipped) and imports nothing. `node wasm/run.mjs bank.wasm` gives total wait 16981 and 4,001 events for 1,000 customers, and total wait 12889729 for 1,000,000, the same as the native program. Headless Chrome gave the same numbers.
- 1,000,000 customers, the whole call with input generation and the Lindley check, took about 240 to 270 ms in node on a quiet machine. Memory was 131 MiB and did not grow over repeated calls.
- With the linkers that were on the machine before (LLD 16 from rustup and from Zig) the build fails: `Unknown attribute kind (102)`.
- Not tried: arrays and strings across the boundary, state kept between calls, recovery after a trap, Safari, Firefox, phones, Web Workers.

### Thread-backed processes are possible but small (section 3.3)

`blood run tasks_spike.main -- threads N ROUNDS` runs N processes as `PoolTasks` tasks that block between holds. With a carrier limit of 254, 253 processes ran and 254 never finished. Throughput was between 150,000 and 200,000 holds a second.

### State-machine processes work (section 3.3, OPEN-2, OPEN-5)

- `process/kernel.blood`: an event list ordered by (time, priority, sequence), a resource whose units are linear tokens, and a `Process` trait.
- `process/customer.blood`: a customer of a single-server queue as a linear enum.
- `process/queue_tests.blood`: for eight seeds, every one of 2,000 waiting times equals the Lindley recursion, on both test engines.
- `refused/leaked_unit.blood.txt`: dropping a state that holds a unit is rejected.
- `refused/stored_capture.blood.txt` and `refused/fallible_callback.blood.txt`: a stored callback cannot capture and cannot declare a failure.

### The process trait can be simpler, and a stopped run can be closed (OPEN-8, OPEN-9)

- `process/stepper.blood`: a trait whose `step` takes the state by value and returns the next state, and whose `close` consumes a process the run leaves unfinished. The kernel keeps each process in an optional slot and does the swap.
- `process/horizon_tests.blood`: a queue stopped in the middle of its run has every unit back after closing, for eight seeds, and the customers served so far have the waits of the full run. A third test confirms that some stopping time does catch a customer in service.
- `blood run process_spike.main -- N steps`: five million customers took 241 to 253 ms on the new trait and 232 to 242 ms on the old one.

### Integer ticks cost nothing (OPEN-3)

- `process/clock.blood`: an event list generic over a `Time` trait, implemented for `f64` and `i64`.
- `process/clock_tests.blood`: ten holds of 0.1 end before one hold of 1.0 in doubles, and tie with it in ticks. SimPy gives the same two answers for floats and integers.
- `blood run process_spike.main -- N clock`: 20 million holds took about 640 ms in doubles and 576 ms in ticks.

### State belongs in fields, not services (OPEN-7)

- `services/rng.blood`: one generator held in a field of a state struct and in a service. The layer's state has to sit behind a shared mutex.
- `blood run services_spike.main -- N`: 50 million draws took 46 ms from the field and about 440 ms from the service.

### Tests can reach the host on the native engine only (OPEN-10)

- `services/interop_tests.blood`: a test starts a child process and reads a file. Both pass on the native engine and are refused by the VM engine. File paths are relative to the directory `blood test` was started in.

### SimPy 4.1 (sections 3.2 and 4.4)

- `simpy/priority.py`: an interrupt beats a timeout at the same time, `run(until=T)` stops before ordinary events at T, and a new process starts before ordinary events at the same time.
- `simpy/gg1.py`: the prototype's queue in SimPy on identical inputs. The script checks that both give the same waiting times.

Event-loop times for one million customers:

| Implementation | Time | Events |
| --- | --- | --- |
| SimPy 4.1.2 | 6.2 s | 6.0 million |
| Prototype, each arrival schedules the next | 38 ms | 2.85 million |
| Prototype, all arrivals on the event list up front | 521 ms | 2.85 million |

The prototype does much less per event than SimPy: it has no cancellation, trace, condition events or statistics. The numbers say the design is not slow; they do not predict the library's speed.
