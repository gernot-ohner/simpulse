# Maintaining simpulse

For people who work on simpulse itself. How to use it is in the [README](../README.md).

## Development

The Blood version is pinned to 0.0.30 by the `toolchain` field of `workspace.blood`, as section 4.9 of the spec requires. The commands below cover every package of the workspace.

```
blood check
blood test
blood lint
```

`blood lint` is clean. `blood-lint.json` turns one rule off, `shared_core_fan_in`: it objects to three public functions over one private helper, and the two places it names are meant that way. `add_store`, `add_filter_store` and `add_priority_store` are SimPy's three store types, and `RngState.after`, `stream` and `substream` are three different jumps.

`blood test` last gave 763 passed, 0 failed and 3 skipped. The three skipped tests are in the spike packages and show limits of Blood; `spike/run.sh` runs them.

`ci/check_docs.py` fails when

- a marked block of code or output in the README, [concepts.md](concepts.md), [the SimPy table](simpy-to-simpulse.md), [the porting guide](porting-from-simpy.md), [the experiments guide](experiments.md) or the README of the job shop or the flow line differs from the code in [docs/code/](code/), `examples/job_shop` or `examples/flow_line`, or from what it prints;
- the SimPy table has a name that the library does not have, or code that is not compiled;
- an example in a doc comment of the library is not in docs/code, or the one of `simpulse.Model` is not the first model of the README;
- an example or a file of docs/code lets a process reach its last state without `sim.end`;
- the command of [Install](../README.md#install) does not give a package that `blood check` accepts;
- the version of `package.blood` is not the one in the install command, in a sentence "simpulse is at version ..." or in the tag command of [Releasing](#releasing), or the README asks for another Blood version than `workspace.blood` pins.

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

Every push to any branch runs the [CI workflow](../.github/workflows/ci.yml) on GitHub Actions. One job typechecks, lints and tests the workspace, checks that every public item has a doc comment (`ci/check_api_docs.py`), checks the documentation, and runs the library's own tests on both test engines (without the `slow` and `native-only` tests on the VM) and in a release build. The other has Python and runs `spike/run.sh`, `differential/run.sh`, `differential/simpy_cases/check.sh`, `examples/compare.sh 40`, `examples/job_shop/check.sh` and `examples/flow_line/check.sh`. A separate workflow, [Newest Blood](../.github/workflows/newest-blood.yml), runs once a day and repeats the checks on the newest Blood release when that is newer than the pin; it blocks nothing. CI restores no cache and installs Blood with [ci/install-blood.sh](../ci/install-blood.sh), which takes the version from `workspace.blood` and refuses an archive whose hash is not in [ci/blood-toolchain.sha256](../ci/blood-toolchain.sha256); a toolchain upgrade therefore needs a new line in that file.

The package is a library with no `entry:` field and no `@export` functions, so `blood build` has nothing to produce on its own.

## The page and the paper

The library's home page and the live queue lab at <https://simpulse.ohner.dev> are not in this repository, and neither is the paper about the library. They were here until the first release and can be found in the history before the tag `v0.1.0`. They left so that `blood pkg add`, which copies the whole tree at the tag, gives people the library and what checks it, and so that work on the page does not meet work on the library in the same files. The lab's model is a package that depends on simpulse as any other does. Since it left, nothing in this repository builds the library for WebAssembly: the page's repository does, and its tests run the engine. [spike/README.md](../spike/README.md) has what the build needs.

## Moving to a new Blood release

Blood is pre-alpha and a release can come every day. The [Newest Blood](../.github/workflows/newest-blood.yml) workflow fails on the day one appears, at the latest because `package.lock` still takes the `verify` package of the old release. Blood's own sheet for the move is `share/migrations/UPGRADE.md` in the new toolchain; for this repository the steps are:

1. `blood toolchain install <version>`, then with `BLOOD_TOOLCHAIN=local` and the new compiler: `blood pkg update` and `blood rewrite --to <version> --from <old> --apply --allow-dirty`. They change `package.lock` and the pin in `workspace.blood`.
2. Add the three archive hashes of the release's `SHA256SUMS.txt` to [ci/blood-toolchain.sha256](../ci/blood-toolchain.sha256).
3. Write the new version where the pages name the version Blood is at: the README's "You need Blood ...", the first paragraph of this page and of the spec, [status.md](status.md), [porting-from-simpy.md](porting-from-simpy.md), [simpy-to-simpulse.md](simpy-to-simpulse.md) and the workspace file that `differential/churn.sh` writes. Where a page or a comment says what a Blood version does, change the version only after trying it again: `spike/run.sh` shows the copies of `match move`, and the function in [experiments.md](experiments.md) must still be refused. Dated measurements keep their version.
4. Run what CI runs (the list is above), then merge.
5. Run step 4 of Releasing against the newest tag with the new compiler. If the tag no longer builds, a new release is due.

## Releasing

A release is a tag: Blood has no central registry, and `blood pkg add` reads the package straight from this repository at the tag. Version 0.1.0 was the first; the repository became public on 31 December 2026.

The order matters: the tag must point at a tree that already describes itself as released, because that tree is what `blood pkg add` gives people.

1. Make the release commit. Set `version` in `package.blood`. Write the new version in the install command of the README, in the sentence "simpulse is at version ..." of the README, [SECURITY.md](../SECURITY.md), [porting-from-simpy.md](porting-from-simpy.md) and [simpy-to-simpulse.md](simpy-to-simpulse.md), and in the tag command of step 3 here. Take out the paragraph of the README's Install section that says what `main` has ahead of the last version, and the entry "Since version ..." of [status.md](status.md). `ci/check_docs.py` fails when one of them disagrees with `package.blood`, or when the README does not ask for the Blood version that `workspace.blood` pins; the Blood version in the other pages is changed by hand. Merge to `main`.
2. Wait until CI is green on the commit that `main` now points to. After a merge that is the merge commit.
3. Tag that commit of `main`, the one CI checked, and push the tag: `git tag v0.2.0 && git push origin v0.2.0`.
4. Try the command of [Install](../README.md#install) in a new package, without your own access to GitHub: with `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_NOSYSTEM=1` and `GIT_TERMINAL_PROMPT=0`, so that Git has no credential helper, and with `BLOOD_PKG_CACHE` set to an empty directory. Then `blood check` and `blood run` with the README's first model. This was done on 31 December 2026 for 0.1.0, on Blood 0.0.29, against the commit that was then tagged, and the program printed what the README shows. It was done again on 1 January 2027 with Blood 0.0.30, against the tag, with the same output: a release does not need a new tag for each Blood release.
5. Write the new version into the page's install command, in the page's repository, and republish the page.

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
- [package.blood](../package.blood): the library package `simpulse`. Its `src` field names [src/](../src/), which holds every file of the library and its tests; the files in the next lines are there. Blood's own layout puts them beside `package.blood`; they are in a folder so that the repository's first page shows the README and not ninety files.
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
- [differential/](../differential/): random models that use every construct of M3, run in simpulse and in SimPy and compared event by event. `differential/run.sh` runs 5,000 of them, then 40 long ones (`churn.sh`) and 10,000 about conditions inside conditions (`trees.sh`).
  - `differential/simpy_cases/` has the 124 recorded SimPy cases, and `check.sh` there runs them again.
  - `differential/review_cases/` has the cases of the two reviews.
- [workspace.blood](../workspace.blood): groups the library with the examples, the differential package and the spike packages, and pins the Blood version.
- [blood-lint.json](../blood-lint.json): switches on the linter's naming rules.
- [spike/](../spike/README.md): the M0 experiments, with a script that reproduces them.
- [ci/](../ci/) and [.github/workflows/ci.yml](../.github/workflows/ci.yml): the CI pipeline, the script that installs the pinned Blood toolchain, and the check of the documentation with its tests.
- [SECURITY.md](../SECURITY.md): how to report a security problem.
- [AGENTS.md](../AGENTS.md): pointers for coding agents, also generated by `blood new`.
