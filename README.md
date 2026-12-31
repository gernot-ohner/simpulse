# simpulse

A discrete-event simulation library for the Blood language, aiming at feature parity with the core of SimPy 4.1. Its distinguishing property is meant to be evidence of correctness: every kernel and resource behaviour is checked against an independent oracle, and the checks ship with the library.

The name combines SimPy and pulse: an event is a discrete beat.

## Status

The event-scheduling core (milestone M1), the process layer and `Resource` (M2) are built. The other resource types, interrupts, condition events, random variates and statistics are not. Blood is pre-alpha (0.0.28), and the spec marks which of its statements about Blood were verified against that compiler and which are still proposals.

- M0, a feasibility spike, is complete. It answered every question it was given; the answers, and the questions opened since, are in [section 6 of the spec](docs/spec.md#6-open-questions). The main result is that processes are written as state machines, because Blood tasks run in virtual time only inside its test VM. The experiments are in [spike/](spike/README.md).
- M1 is merged into `main`. It has the calendar, a naive reference kernel, the trace and their tests.
- M2 is complete and merged into `main`. It has processes, a first-in-first-out `Resource`, and an example. The waiting times of simulated queues equal the Lindley and Kiefer-Wolfowitz recursions exactly, and the exact metamorphic relations built so far pass.
- M3 to M5 have not been started.

## The kernel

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

## Processes and resources

A process is a value of the model's own type, usually an enum with one variant per waiting point. It implements the `Process` trait: `step` takes the state and returns the next one, and `close` consumes a process when the model is finished. These are two of the states of a customer in [examples/queue/bank.blood](examples/queue/bank.blood):

```
.Queued { id, arrived, service } => match sim.collect() {
    .Some(unit) => {
        sim.observe(id, sim.now() - arrived)
        sim.hold(pid, service)
        Actor.Serving { unit }
    }
    .None => Actor.Queued { id, arrived, service }
},
.Serving { unit } => {
    sim.release(move unit)
    Actor.Done
}
```

- `Model<P>` owns the simulation state (`Sim`) and the processes. `Model.run` and `Model.run_until` execute wakes, and `Model.finish` closes every process and returns a `Report`.
- A process asks to be woken with `sim.hold` or `sim.request`. A granted request is always an event: the process is woken and takes its unit with `sim.collect()`. A release is an event too, as in SimPy: the next in line is granted when it is processed.
- Keep to one outstanding hold or request per process until M3 brings cancellation.
- A `Unit` is linear, so a process that drops one does not compile.
- Nothing on a `Model` or a `Sim` fails except `Model.finish`, which reports the first model error.
- Time is `f64` in the process layer. Integer ticks exist only in `Calendar<T>`.
- Keep lists out of process states. When Blood 0.0.28 takes such a state apart with `match move`, it copies every owned field except the one bound last in the pattern, which makes a run quadratic. `sim.add_series` stores lists of numbers in the simulation state instead. `spike/copies` has the smallest case.

[Section 3.5 of the spec](docs/spec.md#35-resources) has the whole process and the reasons for these rules.

## Example

`examples/queue` is a single-server queue: a source, its customers and one server. It is a package of its own that depends on the library by name, and it checks its waiting times against the Lindley recursion.

```
blood run queue.main -- 100000
```

It is the same model on the same inputs as [spike/simpy/gg1.py](spike/simpy/gg1.py). For 1,000,000 customers the event loop took 184 to 199 ms in a release build on an Apple M1 Pro, and 5,547 ms in SimPy 4.1.2, with identical results (30 December 2026, Blood 0.0.28). This is one model on one machine; [section 3.3 of the spec](docs/spec.md#33-kernel-in-two-layers) has the details.

## Live queue lab

`web/` is a one-page demonstration that runs the library in a browser. `web/lab` is a model of an M/M/c queue on the library; compiled to WebAssembly it is `web/site/lab.wasm`, 44 KB. The page in `web/site` runs it in a Web Worker for the servers, rates, number of customers and seed a visitor chooses, charts the result beside the Erlang C steady state, and reports how many waiting times differ from the Kiefer-Wolfowitz recursion, which is none for a correct run. The page has no dependencies and makes no requests to other hosts.

```
python3 -m http.server --directory web/site 8765
```

Then open `http://localhost:8765`. A run of 1,000,000 customers, including the check, took about 300 to 350 ms in Chrome on an Apple M1 Pro. The page was checked in Chrome only.

The lab is published at <https://simpulse.ohner.dev>, as the static assets of a Cloudflare Worker named `simpulse-lab` (first published 30 December 2026). Nothing republishes it automatically. To republish after a change, follow Cloudflare's [direct upload](https://developers.cloudflare.com/workers/static-assets/direct-upload/) steps:

1. `node web/publish.mjs manifest` prints the manifest of the ten files a visitor needs. Tests, the mock engine and build records are left out.
2. Start an upload session for the Worker with that manifest (`POST /accounts/{account}/workers/scripts/simpulse-lab/assets-upload-session`). This call needs the account's authorization.
3. `node web/publish.mjs upload ACCOUNT_ID SESSION.json OUT.txt` uploads the files the session asks for, using the session's one-hour upload token, and writes the completion token.
4. Create the new version from the completion token (`PUT /accounts/{account}/workers/scripts/simpulse-lab` with `assets.jwt` in the metadata). This call needs the account's authorization too.

A new version took under a minute to reach the address; in the first seconds some files answered with HTTP 500.

`web/build.sh` rebuilds `lab.wasm`; it needs `wasm-ld` from LLVM 21 or later (`BLOOD_WASM_LD` names it), which CI does not have. The file is therefore committed, with a fingerprint of its sources in `web/site/lab.wasm.sources`. CI runs `web/sources.sh --check`, which fails when the library or the model has changed without a rebuild, then `node web/site/engine.test.mjs` and `node web/site/page.test.mjs`. The second also drives the page in headless Chrome.

## Contents

- [docs/spec.md](docs/spec.md): the specification, draft 0.4 (30 December 2026). It covers purpose and scope, the oracles used as ground truth, the design, the verification plan, milestones, open questions and risks.
- [package.blood](package.blood): the library package `simpulse`.
- `time.blood`, `calendar.blood`, `trace.blood` and `reference.blood`: the kernel.
- `sim.blood`, `model.blood` and `resource.blood`: the process layer and `Resource`.
- Files ending in `_tests.blood`: the tests.
  - `script_tests.blood`, `laws_check_tests.blood` and `mutant_tests.blood` are utilities that the kernel's property tests share.
  - `oracle_tests.blood` has the two queueing recursions, and `relations_tests.blood` has the oracle check and the metamorphic relations.
  - `queue_tests.blood` has the queueing cases they share, and `queue_mutant_tests.blood` a second queue with eleven seeded faults. `queue_faults_tests.blood` requires every fault to be caught.
- [examples/queue/](examples/queue/): the example above, with its tests.
- [web/](web/): the live queue lab above. `web/lab` is its model, `web/site` the page, the engine and their tests.
- [differential/](differential/): random models with several resources, run in simpulse and in SimPy and compared event by event. `differential/run.sh` runs 5,000 of them.
- [workspace.blood](workspace.blood): groups the library with the example, the lab's model, the differential package and the spike packages, and pins the Blood version.
- [blood-lint.json](blood-lint.json): switches on the linter's naming rules.
- [spike/](spike/README.md): the M0 experiments, with a script that reproduces them.
- [ci/](ci/) and [.github/workflows/ci.yml](.github/workflows/ci.yml): the CI pipeline and the script that installs the pinned Blood toolchain.
- [AGENTS.md](AGENTS.md): pointers for coding agents, also generated by `blood new`.

## Development

The Blood version is pinned to 0.0.28 by the `toolchain` field of `workspace.blood`, as section 4.9 of the spec requires. The commands below cover the library, the example and the spike packages.

```
blood check
blood test
blood lint
```

The heavy property tests are tagged `slow`, because they exceed the step budget of Blood's VM test engine. One test that counts buffer copies is tagged `native-only`, because the VM makes copies that compiled code does not. To run the library's tests on that engine, leave both out:

```
blood test simpulse --engine vm --skip-tag slow --skip-tag native-only
```

Blood ships an agent skill inside its toolchain, in `~/.blood/default/share/skill/`. The code follows the style table of that skill; read it before writing Blood here.

SimPy is the reference implementation for the differential tests. It lives in a virtual environment that git ignores:

```
python3 -m venv .venv
.venv/bin/pip install 'simpy==4.1.*'
```

`spike/run.sh` reproduces every result of the feasibility spike, including the SimPy checks. `differential/run.sh` compares 5,000 random models with SimPy; both need the Python environment above.

Every push to any branch runs the [CI workflow](.github/workflows/ci.yml) on GitHub Actions. One job typechecks, lints and tests the workspace, and runs the library's own tests on both test engines (without the `slow` and `native-only` tests on the VM) and in a release build. The other runs `spike/run.sh`. CI installs Blood with [ci/install-blood.sh](ci/install-blood.sh), which takes the version from `workspace.blood` and refuses an archive whose hash is not in [ci/blood-toolchain.sha256](ci/blood-toolchain.sha256); a toolchain upgrade therefore needs a new line in that file.

The package is a library with no `entry:` field and no `@export` functions, so `blood build` has nothing to produce on its own.

## Milestones

| Milestone | Content |
| --- | --- |
| M0 | Feasibility spike on the open questions (done) |
| M1 | Event-scheduling core, naive reference kernel, trace (done) |
| M2 | Process layer and `Resource` (complete) |
| M3 | Remaining resource types, interrupts, condition events, SimPy harness |
| M4 | Generator, variates, statistics |
| M5 | Experiment runner, model checking of protocols, examples, WebAssembly build |

Exit criteria for each are in [section 5 of the spec](docs/spec.md#5-milestones).
