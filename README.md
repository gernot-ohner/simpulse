# simpulse

simpulse is a discrete-event simulation library for the Blood language: processes that wait for time, for each other and for limited resources, on a simulated clock. Use it to simulate queues, shops, factories, networks or anything else in which things arrive, wait, take time and leave. It has the resource types, events and interrupts of SimPy, with SimPy's order of events, and adds random-number streams, replications and confidence intervals. Blood is pre-alpha and simpulse is at version 0.1.0, so names can still change.

## Install

You need Blood 0.0.28. Blood has no central registry: a package is added straight from its Git repository. In a new package:

```sh
blood new shop
cd shop
blood pkg add github:gernot-ohner/simpulse@v0.1.0 --caps Scheduler
```

The last command adds simpulse to `deps` in `package.blood` and pins it in `package.lock`. `--caps Scheduler` allows the library to run replications on worker tasks; without it `blood check` refuses the library. **simpulse is not released yet, and the tag `v0.1.0` does not exist yet**; [Before the release](#before-the-release) says what works until then.

## A first model

A shop: a customer comes every 4 minutes on average and needs a clerk for 6 minutes on average, both at random. How long do customers wait with two clerks, and with three? Put this into `main.blood` and call `blood run`:

<!-- code: docs/code/main.blood -->
```blood
namespace shop

// Every process is a variant of one enum: a variant for each point at which it waits, with what
// it needs to go on.
linear enum Actor {
    Source { left: u64, gaps: simpulse.RngStream, services: simpulse.RngStream, gap: simpulse.Dist, service: simpulse.Dist, clerks: simpulse.ResourceId },
    Arriving { service: f64, clerks: simpulse.ResourceId },
    Queued { arrived: f64, service: f64 },
    Served { unit: simpulse.Unit },
    Gone,
}

const WAIT: u64 = 0

impl simpulse.Process for Actor {
    // Called each time the process is woken. Returns the state in which it waits next.
    fn step(move a: Actor, wake: simpulse.Wake, pid: u64, mut sim: simpulse.Sim, mut born: Vec<Actor>) -> Actor {
        match move a {
            .Source { left, gaps, services, gap, service, clerks } => {
                if wake is .Held { .. } {
                    sim.spawn(mut born, Actor.Arriving { service: services.draw(service), clerks })
                    left -= 1
                }
                if left == 0 {
                    sim.end(pid, 0.0)
                    return Actor.Gone
                }
                sim.hold(pid, gaps.draw(gap))
                Actor.Source { left, gaps, services, gap, service, clerks }
            }
            .Arriving { service, clerks } => {
                sim.request(clerks, pid)
                Actor.Queued { arrived: sim.now(), service }
            }
            .Queued { arrived, service } => match sim.collect() {
                .Some(unit) => {
                    sim.observe(WAIT, sim.now() - arrived)
                    sim.hold(pid, service)
                    Actor.Served { unit }
                }
                .None => Actor.Queued { arrived, service }
            },
            .Served { unit } => {
                sim.release(move unit)
                sim.end(pid, 0.0)
                Actor.Gone
            }
            .Gone => Actor.Gone
        }
    }

    // Called for each process when the model is finished: a unit still held goes back.
    fn close(move a: Actor, pid: u64, mut sim: simpulse.Sim) {
        match move a {
            .Served { unit } => sim.release(move unit),
            .Source { .. } => {}
            .Arriving { .. } => {}
            .Queued { .. } => {}
            .Gone => {}
        }
    }

    // `Gone` holds nothing, so the memory of customers who have left can be used again.
    fn closes_quietly() -> bool { true }
}

// One replication: 10,000 customers. Returns their mean wait in minutes.
fn mean_wait(clerks: u64, replication: u64) -> f64 fails { simpulse.DistError, simpulse.ModelError } {
    let gap = simpulse.Dist.exponential(4.0)?
    let service = simpulse.Dist.exponential(6.0)?
    let gaps = simpulse.RngStream.nth(simpulse.RngState.default(), 0)
    let services = simpulse.RngStream.nth(simpulse.RngState.default(), 1)
    gaps.reset_to_substream(replication)
    services.reset_to_substream(replication)
    let m = simpulse.Model.new<Actor>()
    let desk = m.sim.add_resource(clerks)
    m.spawn(Actor.Source { left: 10000, gaps, services, gap, service, clerks: desk })
    m.run()
    let report = simpulse.Model.finish(move m)?
    report.tally(WAIT, 0.0).mean() ?? 0.0
}

pub fn main() needs { std.sys.Stdio } fails { std.sys.IoError, simpulse.DistError, simpulse.ModelError, simpulse.EstimateError } {
    for clerks in 2..=3 {
        let e = simpulse.replicate(20) { r => mean_wait(clerks, r)? }?.estimate(0.95)?
        let mean = std.text.fmt_f64_fixed(e.mean, 2)
        let half_width = std.text.fmt_f64_fixed(e.half_width, 2)
        std.sys.Stdio.write_out("$clerks clerks: mean wait $mean min, 95% interval +/- $half_width\n")?
    }
}
```

It prints:

<!-- output of: shop.main -->
```
2 clerks: mean wait 7.85 min, 95% interval +/- 0.40
3 clerks: mean wait 0.96 min, 95% interval +/- 0.04
```

This is twenty independent runs of 10,000 customers for each number of clerks. Queueing theory (Erlang C) gives 7.71 and 0.95 minutes. `ci/check_docs.py` fails if the code or the output above differs from the tested package in [docs/code/](docs/code/).

## Where to go next

- **Coming from SimPy:** [docs/simpy-to-simpulse.md](docs/simpy-to-simpulse.md) has the simpulse call for each SimPy call, and the rules a SimPy user does not expect. [docs/porting-from-simpy.md](docs/porting-from-simpy.md) is a longer guide with recipes and pitfalls.
- **Examples:** [examples/](examples/) has whole models: a single-server queue ([queue](examples/queue/)), a clinic with an experiment ([mmc](examples/mmc/)), and ports of seven SimPy tutorials, such as [carwash](examples/carwash/), [bank_renege](examples/bank_renege/) and [machine_shop](examples/machine_shop/).
- **Experiments:** [docs/experiments.md](docs/experiments.md) covers warm-up, several measures, runs on several processors and the comparison of two systems.
- **Signatures:** `blood map --sig 'simpulse.*'` lists every call, and `blood show --docs simpulse.Sim.request` explains one.

## How it is checked

What the library does is compared with other sources:

- **SimPy 4.1.2.** `differential/run.sh` runs 5,000 random models on both sides and compares them event by event; none differs. `differential/simpy_cases` has 124 small SimPy programs with their recorded logs, which the design follows.
- **Queueing theory.** The waits of simulated queues equal the Lindley and Kiefer-Wolfowitz recursions exactly, and random queues are compared with Erlang C.
- **A second implementation.** The event list is compared with a naive one, and the random-number generator with one in Python, bit for bit.

[docs/status.md](docs/status.md) has the details and what is not built yet.

## Known limits

Some differences from SimPy are deliberate. [Section 6 of the M3 design](docs/m3-design.md#6-gaps) has the full list. The main ones are:

- Events and processes cannot fail. A model fires a signal, or ends a process, with a value that means failure.
- `run(until=event)` has no counterpart; `Model.run_until` takes a time. A process cannot wait for its own release.
- Interrupt causes and the values of signals and ends are numbers. An item in a store is a number and a handle, and a filter is one of four fixed kinds, not a function.
- A request that a process left behind still wakes it when it is granted. If the process ignores the unit, the run ends with the model error `UncollectedGrant`. In SimPy such a unit is lost without a word.
- What a condition has collected has to be taken in the step in which the process hears of the condition. Otherwise a unit is a model error, and an item is dropped without a word.
- A container refuses an amount that is infinite or not a number.
- An id or a ticket of another model is not always noticed, and can then name the wrong object.

One limit is not deliberate:

- **A process that ends still costs memory until the run is over**, unless its type says that closing it needs no care. The kernel keeps the last state of every ended process, because `Model.finish` hands it to `Process.close`. A type whose `close` only consumes the state can declare `fn closes_quietly() -> bool { true }`; the kernel then closes ended processes during the run. A process that stops without calling `sim.end` counts as alive and is kept in any case. The customers of the first model, of `examples/queue` and of the live lab do both, call `sim.end` and close quietly, so one that has left costs next to nothing. Records of finished waits, signals and conditions are used again, so the loops that grew without bound before no longer do: `differential/growth_tests.blood` measures them, and [section 7 of the M3 design](docs/m3-design.md#7-records-that-are-used-again) lists the few bytes that still remain per page of records.

## Processes and resources

A process is a value of the model's own type, usually an enum with one variant per waiting point. It implements the `Process` trait: `step` takes the state and returns the next one, and `close` consumes a process when the model is finished. [The first model](#a-first-model) shows one.

- `Model<P>` owns the simulation state (`Sim`) and the processes. `Model.run` and `Model.run_until` execute wakes, and `Model.finish` closes every process and returns a `Report`.
- A process asks to be woken with `sim.hold`, `sim.request` or one of the calls in [the table](docs/simpy-to-simpulse.md). A granted request is always an event: the process is woken and takes its unit with `sim.collect()`. A release is an event too, as in SimPy: the next in line is granted when it is processed.
- Every call that waits returns a `Ticket`, and the wake that ends the wait carries the same ticket. An interrupt and a preemption are not answers to a wait and carry none.
- A process can wait for several things at once and compare tickets to see which one happened. `sim.cancel` gives a wait up, and `sim.leave` gives a request up in any state. Do so with every wait that is no longer wanted: an old time limit that is still running, and is not part of a condition, wakes the process in a later state.
- Inside a step, the pid that a waiting call takes must be that of the running process. Another one is a model error.
- A `Unit` is linear, so a process that drops one does not compile.
- Nothing on a `Model` or a `Sim` fails except `Model.finish`, which reports the first model error.
- `in_use`, `queue_len`, `level`, `stored`, `has_ended` and `end_value` take the simulation state as `mut`, because a resource, container, store or process that the model does not have is a model error.
- The index in a `ResourceId`, `ContainerId` or `StoreId` is private. `r.number()` gives the number of a resource, for a table in a series for example, and `sim.resource_at(n)` is the way back. `container_at` and `store_at` do the same for the other two.
- Time is `f64` in the process layer. Integer ticks exist only in `Calendar<T>`.
- Keep lists out of process states. When Blood 0.0.28 takes such a state apart with `match move`, it copies every owned field except the one bound last in the pattern, which makes a run quadratic. `sim.add_series` stores lists of numbers in the simulation state instead. `spike/copies` has the smallest case.

[Section 3.5 of the spec](docs/spec.md#35-resources) has the whole process, the reasons for these rules and the list of model errors.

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

## Speed

`examples/queue` is a single-server queue: a source, its customers and one server. It is a package of its own that depends on the library by name, and it checks its waiting times against the Lindley recursion.

```
blood run queue.main -- 100000
```

It is the same model on the same inputs as [spike/simpy/gg1.py](spike/simpy/gg1.py). For 1,000,000 customers the event loop took 126 to 128 ms in a release build on an Apple M1 Pro (nine runs, 31 December 2026, Blood 0.0.28), and 5,547 ms in SimPy 4.1.2 (30 December 2026), with identical results. The whole program needed 93 MB, most of it for the inputs and the waiting times. [docs/performance.md](docs/performance.md) says where the time goes. This is one model on one machine; [section 3.3 of the spec](docs/spec.md#33-kernel-in-two-layers) has the details.

## Live queue lab

`web/` is a one-page demonstration that runs the library in a browser. `web/lab` is a model of an M/M/c queue on the library; compiled to WebAssembly it is `web/site/lab.wasm`, 96,969 bytes. The page in `web/site` runs it in a Web Worker for the servers, rates, number of customers and seed a visitor chooses, charts the result beside the Erlang C steady state, and reports how many waiting times differ from the Kiefer-Wolfowitz recursion, which is none for a correct run. The page has no dependencies and makes no requests to other hosts. It opens with an introduction that says what simpulse is, and a link to a changed or compared run opens at the lab below it.

The page is written for people who run a machine shop. Its introduction shows one month of a milling cell on three shifts, a job an hour and 2.5 hours per job, with three mills and with four: `PICTURED_MONTH` in `web/site/settings.js`, 480 jobs with seed 897. The averages it states, 3.34 h and 31.0 min, and the 84 percent between them are what the engine gives, and the averages lie within 5 percent of Erlang C. The month also lies in the middle half of 2,000 such months with other seeds. `page.test.mjs` checks all of this. The page states results and leaves out how they were measured; the machine, the build and the model behind each figure are in [Example](#example) and in [docs/performance.md](docs/performance.md), and a test keeps such conditions off the page. The lab starts from one of four scenarios: a milling cell (the default), CMM inspection, a turning shop and an overloaded saw. The lab has a random-number generator of its own and makes one run at a time; it does not use the library's streams or experiments.

In the code and in the address of the page, machines are still called `servers` and jobs `customers`, so that links people already have keep working. For the same reason the names of the four scenarios the page had at first (`clinic`, `checkout`, `callcentre`, `overloaded`) are still read. They give the numbers they always gave, and the page shows them as the visitor's own settings.

```
python3 -m http.server --directory web/site 8765
```

Then open `http://localhost:8765`. A run of 1,000,000 customers, including the check, took about 260 ms in Chrome on an Apple M1 Pro (31 December 2026). The page was checked in Chrome only.

The lab is published at <https://simpulse.ohner.dev>, as the static assets of a Cloudflare Worker named `simpulse-lab` (first published 30 December 2026). Nothing republishes it automatically. It was last republished on 31 December 2026, from `main` at commit 6e181f9, with the page addressed to machine shops, its copy rewritten to sell, and the library as of M4 and the experiment runner of M5. To republish after a change, follow Cloudflare's [direct upload](https://developers.cloudflare.com/workers/static-assets/direct-upload/) steps:

1. `node web/publish.mjs manifest` prints the manifest of the thirteen files a visitor needs. Tests, the mock engine and build records are left out.
2. Start an upload session for the Worker with that manifest (`POST /accounts/{account}/workers/scripts/simpulse-lab/assets-upload-session`). This call needs the account's authorization.
3. `node web/publish.mjs upload ACCOUNT_ID SESSION.json OUT.txt` uploads the files the session asks for, using the session's one-hour upload token, and writes the completion token.
4. Create the new version from the completion token (`PUT /accounts/{account}/workers/scripts/simpulse-lab` with `assets.jwt` in the metadata). This call needs the account's authorization too.

A new version took under a minute to reach the address; in the first seconds some files answered with HTTP 500.

`web/build.sh` rebuilds `lab.wasm`; it needs `wasm-ld` from LLVM 21 or later (`BLOOD_WASM_LD` names it), which CI does not have. The file is therefore committed, with a fingerprint of its sources in `web/site/lab.wasm.sources`. CI runs `web/sources.sh --check`, which fails when the library or the model has changed without a rebuild, then `node web/site/engine.test.mjs` and `node web/site/page.test.mjs`. The second also drives the page in headless Chrome.

### When the repository goes public

The page keeps quiet about this repository while it is private. The "Install" section, the "Install" and "Source" links and the matching status are kept in `web/when-public/`, which is not published, and `web/go-public.mjs` puts them into the page. `node web/go-public.mjs --check` prints `private` or `public`.

1. Make the repository public, and turn on private vulnerability reporting in its settings, because [SECURITY.md](SECURITY.md) points to it.
2. Tag the release: `git tag v0.1.0 && git push origin v0.1.0`.
3. Try the command of [Install](#install) in a new package, without your own access to the repository.
4. Run `node web/go-public.mjs`. Running it again changes nothing.
5. In [Install](#install), take out that there is no tag yet, and remove the section [Before the release](#before-the-release).
6. Run `node web/site/page.test.mjs`. It tests the page in the state it is in, and fails when the page, this file and `package.blood` disagree about the version.
7. Commit, and republish the page as described above.

## Before the release

simpulse can be installed as described under [Install](#install) once this repository is public and the release is tagged `v0.1.0`. Until then only people with access can install it, and with a commit in place of the tag, after `gh auth login` and `gh auth setup-git`:

```sh
blood pkg add github:gernot-ohner/simpulse@<40-digit commit> --caps Scheduler
```

This was done on 30 December 2026 in a fresh package made with `blood new`, against commit 8466774 of this repository, which did not need `--caps` yet, and with the program of [The kernel](#the-kernel): adding, `blood check`, `blood test` and `blood run` all worked. `ci/check_docs.py` repeats adding and `blood check` with the first model, from a local clone in place of GitHub.

## Development

The Blood version is pinned to 0.0.28 by the `toolchain` field of `workspace.blood`, as section 4.9 of the spec requires. The commands below cover every package of the workspace.

```
blood check
blood test
blood lint
```

`blood test` last gave 743 passed, 0 failed and 3 skipped. The three skipped tests are in the spike packages and show limits of Blood; `spike/run.sh` runs them.

`ci/check_docs.py` fails when the first model or its output in this file differs from [docs/code/](docs/code/), or when [the SimPy table](docs/simpy-to-simpulse.md) has a name that the library does not have or code that is not compiled, or when the command of [Install](#install) does not give a package that `blood check` accepts. `ci/check_docs_tests.py` plants the faults it has to notice.

The heavy property tests are tagged `slow`, because they exceed the step budget of Blood's VM test engine. The tests that count buffer copies are tagged `native-only`, because the VM makes copies that compiled code does not. To run the library's tests on that engine, leave both out:

```
blood test simpulse --engine vm --skip-tag slow --skip-tag native-only
```

Blood ships an agent skill inside its toolchain, in `~/.blood/default/share/skill/`. The code follows the style table of that skill; read it before writing Blood here.

SimPy is the reference implementation for the differential tests. It lives in a virtual environment that git ignores:

```
python3 -m venv .venv
.venv/bin/pip install 'simpy==4.1.2'
```

`spike/run.sh` reproduces every result of the feasibility spike, including the SimPy checks. `differential/run.sh` compares 5,000 random models with SimPy, and `differential/simpy_cases/check.sh` compares the recorded cases with what SimPy does now. `examples/compare.sh [COUNT]` runs every ported example and its SimPy original on the same random draws, 200 seeds each by default. All four need the Python environment above. The cases were recorded with Python 3.11.

Every push to any branch runs the [CI workflow](.github/workflows/ci.yml) on GitHub Actions. One job typechecks, lints and tests the workspace, checks that every public item has a doc comment (`ci/check_api_docs.py`), checks the documentation, and runs the library's own tests on both test engines (without the `slow` and `native-only` tests on the VM) and in a release build. Another checks that `lab.wasm` matches its sources and tests the engine and the page of the live queue lab. The third runs `spike/run.sh`, `differential/run.sh`, `differential/simpy_cases/check.sh` and `examples/compare.sh 40`. A separate workflow, [Newest Blood](.github/workflows/newest-blood.yml), runs once a day and repeats the checks on the newest Blood release when that is newer than the pin; it blocks nothing. CI restores no cache and installs Blood with [ci/install-blood.sh](ci/install-blood.sh), which takes the version from `workspace.blood` and refuses an archive whose hash is not in [ci/blood-toolchain.sha256](ci/blood-toolchain.sha256); a toolchain upgrade therefore needs a new line in that file.

The package is a library with no `entry:` field and no `@export` functions, so `blood build` has nothing to produce on its own.

## Contents

- [docs/simpy-to-simpulse.md](docs/simpy-to-simpulse.md): SimPy's calls and the simpulse calls that do the same.
- [docs/porting-from-simpy.md](docs/porting-from-simpy.md): a guide written while porting seven SimPy tutorials.
- [docs/code/](docs/code/): a package with the code that this file and the SimPy table show, and its tests. `ci/check_docs.py` compares them.
- [docs/status.md](docs/status.md): what has been built, by milestone.
- [docs/spec.md](docs/spec.md): the specification, draft 0.4 (30 December 2026). It covers purpose and scope, the oracles used as ground truth, the design, the verification plan, milestones, open questions and risks.
- [docs/m3-design.md](docs/m3-design.md): the design of M3. It covers tickets, interrupts, signals, conditions and the resource types, and where they differ from SimPy.
- [docs/simpy-semantics.md](docs/simpy-semantics.md): what SimPy 4.1.2 does, event by event, as numbered rules with source lines and cases.
- [docs/simpy-suspected-bugs.md](docs/simpy-suspected-bugs.md): behaviour of SimPy that looks accidental, and what its issue tracker says about it. Nothing has been reported upstream from here.
- [docs/reviews/](docs/reviews/): two independent reviews of M3, one of the kernel and one of the resource types. They describe the code before the fixes.
- [docs/later.md](docs/later.md): ideas that were looked at and set aside, with what is known about each. The first is calling simpulse from Rust.
- [docs/performance.md](docs/performance.md): where the kernel's time goes, what each optimisation gained, and the ideas that did not work.
- [bench/](bench/): three benchmarks (a queue, customers who give up, a signal with many listeners) and the per-operation costs, with a test that their traces do not change.
- [package.blood](package.blood): the library package `simpulse`.
- `time.blood`, `calendar.blood`, `trace.blood` and `reference.blood`: the kernel.
- `sim.blood`, `model.blood` and `resource.blood`: the process layer and `Resource`.
- `ticket.blood`, `interrupt.blood`, `signal.blood` and `condition.blood`: giving up waits, interrupts and the end of a process, signals, and conditions. `link.blood` and `ask.blood` are the internal parts they share with the resource types.
- `rng.blood` and `variates.blood`: the generator with its streams, and the distributions.
- `stats.blood`, `estimate.blood` and `replications.blood`: collectors, confidence intervals, and replications in turn.
- `experiment.blood` and `parallel.blood`: experiments, and their replications on worker tasks.
- `priority.blood`, `container.blood` and `store.blood`: the other six resource types. `pyheap.blood` is the heap of the priority store, which orders equal keys as Python's `heapq` does.
- Files ending in `_tests.blood`: the tests.
  - `script_tests.blood`, `laws_check_tests.blood` and `mutant_tests.blood` are utilities that the kernel's property tests share.
  - `oracle_tests.blood` has the two queueing recursions, and `relations_tests.blood` has the oracle check and the metamorphic relations.
  - `queue_tests.blood` has the queueing cases they share, and `queue_mutant_tests.blood` a second queue with eleven seeded faults. `queue_faults_tests.blood` requires every fault to be caught.
- [examples/queue/](examples/queue/): the single-server queue of [Speed](#speed), with its tests.
- [examples/mmc/](examples/mmc/): an experiment, a clinic with two doctors run thirty times.
- Seven models of the SimPy documentation, each with the SimPy original beside the port, which prints the same lines: [bank_renege](examples/bank_renege/) (a request with a time limit), [carwash](examples/carwash/) (waiting for another process), [gas_station](examples/gas_station/) (`Container`), [machine_shop](examples/machine_shop/) (interrupts and preemption), [movie_renege](examples/movie_renege/) (a shared signal), [process_communication](examples/process_communication/) and [event_latency](examples/event_latency/) (`Store`). Run one with `blood run carwash.main`.
- [examples/porting/](examples/porting/): what the ports share (recorded random draws, Python's number formats), and SimPy's MIT licence.
- [docs/experiments.md](docs/experiments.md): how to write an experiment and what its results guarantee.
- [verification/stats/](verification/stats/): the script that plants faults in the statistics and experiments, and the one that computes the table of t quantiles.
- [web/](web/): the live queue lab above. `web/lab` is its model, `web/site` the page, the engine and their tests.
- [differential/](differential/): random models that use every construct of M3, run in simpulse and in SimPy and compared event by event. `differential/run.sh` runs 5,000 of them, then 40 long ones (`churn.sh`) and 10,000 about conditions inside conditions (`trees.sh`).
  - `differential/simpy_cases/` has the 124 recorded SimPy cases, and `check.sh` there runs them again.
  - `differential/review_cases/` has the cases of the two reviews.
- [workspace.blood](workspace.blood): groups the library with the example, the lab's model, the differential package and the spike packages, and pins the Blood version.
- [blood-lint.json](blood-lint.json): switches on the linter's naming rules.
- [spike/](spike/README.md): the M0 experiments, with a script that reproduces them.
- [ci/](ci/) and [.github/workflows/ci.yml](.github/workflows/ci.yml): the CI pipeline, the script that installs the pinned Blood toolchain, and the check of the documentation with its tests.
- [SECURITY.md](SECURITY.md): how to report a security problem.
- [AGENTS.md](AGENTS.md): pointers for coding agents, also generated by `blood new`.

## Licence

simpulse is under the [MIT licence](LICENSE).
