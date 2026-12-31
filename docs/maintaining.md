# Maintaining simpulse

For people who work on simpulse itself. How to use it is in the [README](../README.md).

## Development

The Blood version is pinned to 0.0.29 by the `toolchain` field of `workspace.blood`, as section 4.9 of the spec requires. The commands below cover every package of the workspace.

```
blood check
blood test
blood lint
```

`blood lint` is clean. `blood-lint.json` turns one rule off, `shared_core_fan_in`: it objects to three public functions over one private helper, and the two places it names are meant that way. `add_store`, `add_filter_store` and `add_priority_store` are SimPy's three store types, and `RngState.after`, `stream` and `substream` are three different jumps.

`blood test` last gave 777 passed, 0 failed and 3 skipped. The three skipped tests are in the spike packages and show limits of Blood; `spike/run.sh` runs them.

`ci/check_docs.py` fails when

- a marked block of code or output in the README, [concepts.md](concepts.md), [the SimPy table](simpy-to-simpulse.md), [the porting guide](porting-from-simpy.md), [the experiments guide](experiments.md) or the README of the job shop or the flow line differs from the code in [docs/code/](code/), `examples/job_shop` or `examples/flow_line`, or from what it prints;
- the SimPy table has a name that the library does not have, or code that is not compiled;
- an example in a doc comment of the library is not in docs/code, or the one of `simpulse.Model` is not the first model of the README;
- an example or a file of docs/code lets a process reach its last state without `sim.end`;
- the command of [Install](../README.md#install) does not give a package that `blood check` accepts.

`ci/check_docs_tests.py` plants the faults it has to notice.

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

`spike/run.sh` reproduces every result of the feasibility spike, including the SimPy checks. `differential/run.sh` compares 5,000 random models with SimPy, and `differential/simpy_cases/check.sh` compares the recorded cases with what SimPy does now. `examples/compare.sh [COUNT]` runs every ported example and its SimPy original on the same random draws, 200 seeds each by default. All four need the Python environment above. `examples/job_shop/check.sh` compares the job shop with a program in plain Python and needs only `python3`. The cases were recorded with Python 3.11.

Every push to any branch runs the [CI workflow](../.github/workflows/ci.yml) on GitHub Actions. One job typechecks, lints and tests the workspace, checks that every public item has a doc comment (`ci/check_api_docs.py`), checks the documentation, and runs the library's own tests on both test engines (without the `slow` and `native-only` tests on the VM) and in a release build. Another checks that `lab.wasm` matches its sources and tests the engine and the page of the live queue lab. The third has Python and runs `spike/run.sh`, `differential/run.sh`, `differential/simpy_cases/check.sh`, `examples/compare.sh 40`, `examples/job_shop/check.sh` and `examples/flow_line/check.sh`. A separate workflow, [Newest Blood](../.github/workflows/newest-blood.yml), runs once a day and repeats the checks on the newest Blood release when that is newer than the pin; it blocks nothing. CI restores no cache and installs Blood with [ci/install-blood.sh](../ci/install-blood.sh), which takes the version from `workspace.blood` and refuses an archive whose hash is not in [ci/blood-toolchain.sha256](../ci/blood-toolchain.sha256); a toolchain upgrade therefore needs a new line in that file.

The package is a library with no `entry:` field and no `@export` functions, so `blood build` has nothing to produce on its own.

## Live queue lab

The library home page in `web/site/index.html` introduces simpulse to simulation programmers and coding agents, and `web/site/lab.html` hosts the interactive queue lab on its own page. The home page pairs the headline with a live two-run WebAssembly replay (3 servers vs 4 servers on the same 480 customers), compares speed and event order with SimPy, shows a selection from the [SimPy table](simpy-to-simpulse.md), and explains compile-time resource safety and parallel experiments. Top navigation links point to real pages (`lab.html`, `./`, and GitHub). `page.test.mjs` checks the table, replay, release state and claims against the repository. Measurement details belong in [Speed](../README.md#speed) and [Performance](performance.md).

`web/lab` is an M/M/c queue on simpulse. Its WebAssembly file, `web/site/lab.wasm`, is 96,553 bytes. The lab page runs it in a Web Worker, charts the results beside the Erlang C steady state and counts waits that differ from the Kiefer-Wolfowitz recursion. The count should be zero. The lab has its own random-number generator and does not use the library’s streams or experiment runner. Neither page has external dependencies or makes requests to other hosts.

The replay on the home page compares three and four servers with the same 480 customers and seed 897 (`REPLAY_MODEL` in `web/site/settings.js`). The average waits are 3.34 h and 31.0 min, a drop of 84 percent. The tests reproduce both waits, compare them with Erlang C, check the recorded picture and repeat the runs over 2,000 seeds. The replay runs when it comes into view. Without JavaScript or with reduced motion, the picture stays still.

The lab’s address (`lab.html?...`) holds the settings, comparison and selected moment. Legacy shared-run links on the root address (`/?servers=4...`, `/#lab`, `/#about-heading`) redirect automatically to `lab.html` with their settings intact. The four presets use `three` (the default), `two`, `ten` and `overload` as scenario names. Old links with `mills`, `cmm`, `lathes` and `saw` select the corresponding presets. Earlier names (`clinic`, `checkout`, `callcentre`, `overloaded`) still load their original numbers as custom settings.

```
python3 -m http.server --directory web/site 8765
```

Then open `http://localhost:8765`. A run of 1,000,000 customers, including the check, took about 260 ms in Chrome on an Apple M1 Pro (31 December 2026). The page was checked in Chrome only.

The lab is published at <https://simpulse.ohner.dev>, as the static assets of a Cloudflare Worker named `simpulse-lab` (first published 30 December 2026). Nothing republishes it automatically. It was last republished on 31 December 2026, from `main` at commit 5b9e4d4, with the previous machine-shop introduction, and the engine built by Blood 0.0.29 from the library as of M4 and the experiment runner of M5. To republish after a change, follow Cloudflare's [direct upload](https://developers.cloudflare.com/workers/static-assets/direct-upload/) steps:

1. `node web/publish.mjs manifest` prints the manifest of the fifteen files a visitor needs. Tests, the mock engine and build records are left out.
2. Start an upload session for the Worker with that manifest (`POST /accounts/{account}/workers/scripts/simpulse-lab/assets-upload-session`). This call needs the account's authorization.
3. `node web/publish.mjs upload ACCOUNT_ID SESSION.json OUT.txt` uploads the files the session asks for, using the session's one-hour upload token, and writes the completion token.
4. Create the new version from the completion token (`PUT /accounts/{account}/workers/scripts/simpulse-lab` with `assets.jwt` in the metadata). This call needs the account's authorization too.

A new version took under a minute to reach the address; in the first seconds some files answered with HTTP 500.

`web/build.sh` rebuilds `lab.wasm`; it needs `wasm-ld` from LLVM 21 or later (`BLOOD_WASM_LD` names it), which CI does not have. The file is therefore committed, with a fingerprint of its sources in `web/site/lab.wasm.sources`. CI runs `web/sources.sh --check`, which fails when the library or the model has changed without a rebuild, then `node web/site/engine.test.mjs` and `node web/site/page.test.mjs`. The second also drives the page in headless Chrome.

## Releasing

A release is a tag: Blood has no central registry, and `blood pkg add` reads the package straight from this repository at the tag. Version 0.1.0 was the first; the repository became public on 31 December 2026.

The page has two states. Until the first release it did not name this repository. The install command, the status and the links to the source, guides, examples and tests live in `web/when-public/`, and `node web/go-public.mjs` puts them into `web/site/index.html` and `web/site/lab.html`; running it again changes nothing. `web/release.mjs` renders the same fragments in memory for that script and for the page tests. `node web/go-public.mjs --check` prints `private` or `public`, and it prints `public` since the release commit of 0.1.0. When a fragment in `web/when-public/` was changed and the script has not run since, it prints `mixed` and fails, and the page tests do not start.

The order matters: the tag must point at a tree that already describes itself as released, because that tree is what `blood pkg add` gives people.

1. Make the release commit. Set `version` in `package.blood`. Write the new version in the install command of the README, in `web/when-public/install.html` and `web/when-public/status.html`, and in the tag command of step 3 here. Run `node web/go-public.mjs` and `node web/site/page.test.mjs`; the test fails when one of these disagrees with `package.blood`. No test reads the sentence "simpulse is at version ..." in the README, [SECURITY.md](../SECURITY.md), [porting-from-simpy.md](porting-from-simpy.md) and [simpy-to-simpulse.md](simpy-to-simpulse.md): change it by hand. Merge to `main`.
2. Wait until CI is green on the commit that `main` now points to. After a merge that is the merge commit.
3. Tag that commit of `main`, the one CI checked, and push the tag: `git tag v0.1.0 && git push origin v0.1.0`.
4. Try the command of [Install](../README.md#install) in a new package, without your own access to GitHub: with `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_NOSYSTEM=1` and `GIT_TERMINAL_PROMPT=0`, so that Git has no credential helper, and with `BLOOD_PKG_CACHE` set to an empty directory. Then `blood check` and `blood run` with the README's first model. This was done on 31 December 2026 against the release commit of 0.1.0, on Blood 0.0.29, and the program printed what the README shows.
5. Republish the page as described above.

Private vulnerability reporting must stay on in the repository's settings, because [SECURITY.md](../SECURITY.md) points to it.

## Map of the repository

- [docs/simpy-to-simpulse.md](simpy-to-simpulse.md): SimPy's calls and the simpulse calls that do the same.
- [docs/porting-from-simpy.md](porting-from-simpy.md): a guide written while porting seven SimPy tutorials.
- [docs/code/](code/): a package with the code that the README, the guides and the doc comments show, and its tests. `ci/check_docs.py` compares them.
- [docs/concepts.md](concepts.md): processes, resources and the kernel.
- [docs/status.md](status.md): what has been built, by milestone.
- [docs/spec.md](spec.md): the specification, draft 0.4 (30 December 2026). It covers purpose and scope, the oracles used as ground truth, the design, the verification plan, milestones, open questions and risks.
- [docs/m3-design.md](m3-design.md): the design of M3. It covers tickets, interrupts, signals, conditions and the resource types, and where they differ from SimPy.
- [docs/simpy-semantics.md](simpy-semantics.md): what SimPy 4.1.2 does, event by event, as numbered rules with source lines and cases.
- [docs/simpy-suspected-bugs.md](simpy-suspected-bugs.md): behaviour of SimPy that looks accidental, and what its issue tracker says about it. Nothing has been reported upstream from here.
- [docs/reviews/](reviews/): two independent reviews of M3, one of the kernel and one of the resource types. They describe the code before the fixes.
- [docs/later.md](later.md): ideas that were looked at and set aside, with what is known about each. The first is calling simpulse from Rust.
- [docs/performance.md](performance.md): where the kernel's time goes, what each optimisation gained, and the ideas that did not work.
- [bench/](../bench/): three benchmarks (a queue, customers who give up, a signal with many listeners) and the per-operation costs, with a test that their traces do not change.
- [package.blood](../package.blood): the library package `simpulse`.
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
- [examples/queue/](../examples/queue/): the single-server queue of [Speed](../README.md#speed), with its tests.
- [examples/mmc/](../examples/mmc/): an experiment, a clinic with two doctors run thirty times.
- [examples/job_shop/](../examples/job_shop/): mills that break down, rush jobs, and what a fourth mill buys. `check.sh` there compares it with `independent.py`.
- [examples/flow_line/](../examples/flow_line/): two lathes, a rack that blocks them when it is full, a grinder, a shared setter and rework; it also shows a shop that cannot keep up. `check.sh` there compares it with a replay in plain Python.
- Seven models of the SimPy documentation, each with the SimPy original beside the port, which prints the same lines: [bank_renege](../examples/bank_renege/) (a request with a time limit), [carwash](../examples/carwash/) (waiting for another process), [gas_station](../examples/gas_station/) (`Container`), [machine_shop](../examples/machine_shop/) (interrupts and preemption), [movie_renege](../examples/movie_renege/) (a shared signal), [process_communication](../examples/process_communication/) and [event_latency](../examples/event_latency/) (`Store`). Run one with `blood run carwash.main`.
- [examples/porting/](../examples/porting/): what the ports share (recorded random draws, Python's number formats), and SimPy's MIT licence.
- [docs/experiments.md](experiments.md): how to write an experiment and what its results guarantee.
- [verification/stats/](../verification/stats/): the script that plants faults in the statistics and experiments, and the one that computes the table of t quantiles.
- [web/](../web/): the live queue lab above. `web/lab` is its model, `web/site` the page, the engine and their tests.
- [differential/](../differential/): random models that use every construct of M3, run in simpulse and in SimPy and compared event by event. `differential/run.sh` runs 5,000 of them, then 40 long ones (`churn.sh`) and 10,000 about conditions inside conditions (`trees.sh`).
  - `differential/simpy_cases/` has the 124 recorded SimPy cases, and `check.sh` there runs them again.
  - `differential/review_cases/` has the cases of the two reviews.
- [workspace.blood](../workspace.blood): groups the library with the examples, the lab's model, the differential package and the spike packages, and pins the Blood version.
- [blood-lint.json](../blood-lint.json): switches on the linter's naming rules.
- [spike/](../spike/README.md): the M0 experiments, with a script that reproduces them.
- [ci/](../ci/) and [.github/workflows/ci.yml](../.github/workflows/ci.yml): the CI pipeline, the script that installs the pinned Blood toolchain, and the check of the documentation with its tests.
- [SECURITY.md](../SECURITY.md): how to report a security problem.
- [AGENTS.md](../AGENTS.md): pointers for coding agents, also generated by `blood new`.
