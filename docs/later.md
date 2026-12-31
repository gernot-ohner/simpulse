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
