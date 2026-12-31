# Fixes for SimPy 4.1.2

Seven patches for suspected bugs that are described in [docs/simpy-suspected-bugs.md](../../docs/simpy-suspected-bugs.md). A person can submit them to <https://gitlab.com/team-simpy/simpy>. **Nothing has been posted.**

| Entry | Fix | Patch | New tests (failing before) | Upstream suite | simpulse cases that change | Instructions, common path | Confidence that it is correct |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 5 (8.7) | Serve blocked requests when the first one is cancelled | [0001](patches/0001-cancel-rescan.patch) | 5 (3) | 146 pass | `08_container_cancel_does_not_retry` | at most +0.5 %; giving up at the head of a `Container` queue +3.6 % | high |
| 3 (7.14) | Keep `PreemptiveResource` consistent if the interrupt is refused | [0002](patches/0002-failed-preemption.patch) | 4 (4) | 145 pass | `07_preempt_refused_interrupt`, `07_preempt_refused_when_victim_runs` | at most +0.4 % | high for the consistent state; the choice for a terminated victim is debatable |
| 8, 9 (10.5, 10.4) | Treat failed *until* events of `run()` like successful ones | [0003](patches/0003-run-until-failed-event.patch) | 3 (3) | 144 pass | `10_env_until_failed_event` | no change beyond noise | high for the lost waiters; medium for the handled failure |
| 10 (3.11) | `Event.trigger()` raises on a triggered event | [0004](patches/0004-trigger-twice.patch) | 4 (1) | 145 pass | `03_event_trigger_overwrites` | at most +0.1 % | high |
| 13 (8.10) | `Container.put()` of more than the capacity raises | [0005](patches/0005-container-put-over-capacity.patch) | 1 (1) | 142 pass | `08_container_put_larger_than_capacity` | put/get on a `Container` +1.6 % | high |
| 14 (1.4) | A second `cancel()` has no effect | [0006](patches/0006-cancel-twice.patch) | 1 (1) | 142 pass | `01_leave_cancel_twice` | no change | high |
| 17 (9.13) | Optional: stable `PriorityStore` | [0007](patches/0007-prioritystore-stable.patch) | 1 (1) | 142 pass | `09_prioritystore_ties_not_stable` | see [its report](reports/prioritystore-stable.md): slower for more than about 1,000 items | high that it is stable; low that it is wanted |
| | All seven together | [combined/](patches/combined/) | 19 (14) | 160 pass | the eight cases above | at most +1.6 %; giving up +3.6 % | |

Without a patch, 141 tests pass. No existing test was changed. `10_env_until_processed_event` (entry 9) does not change, because its failed event was defused; the changed behaviour, a failure that nobody handled, has no simpulse case yet.

For each patch, `reports/` has the text of an issue and a merge request, and `evidence/` has:

- `tests-before.txt`, `tests-after.txt`: the tests of the patch on the source of 4.1.2, and the whole suite with the patch;
- `cases.txt`, `cases.diff`: which logs of [differential/simpy_cases/](../../differential/simpy_cases/) change, and how;
- `fuzz.txt`: the order of events in 35,000 random models, compared with 4.1.2;
- `benchmark.txt`: three runs of each workload;
- `example.py` and its output before and after.

## How to apply

Each patch applies on its own to the tag 4.1.2:

```sh
git switch -c my-fix 4.1.2
git am 0001-cancel-rescan.patch
git commit --amend --reset-author --no-edit
```

The author is a placeholder, so the last line is needed. The patches conflict with each other in `CHANGES.rst` and in the tests, and 0001 and 0006 change the same lines of `base.py`. To apply all of them, use `git am patches/combined/*.patch` instead.

0002 should be merged before 0001 or together with it. With 0001 alone, `cancel()` on a `PreemptiveResource` can raise the error that 0002 removes.

The maintainers write `CHANGES.rst` when they make a release. The heading "4.1.3 - unreleased" is a guess; they may prefer a merge request without that part.

## How it was checked

- **Test suite:** real pytest 7.2.2 with Python 3.11.5. The ten benchmark tests are not selected by default and were not run.
- **Timing tests:** `tests/test_rt.py` compares with the wall clock and fails at times on a busy machine, also without a patch (6 of 12 runs). `tests-after.txt` lists every attempt until a run passed; only tests in `test_rt.py` failed in the others. `docs/topical_guides/real-time-simulations.rst` can fail for the same reason.
- **simpulse cases:** the 114 cases ran with Python 3.11. With the source of 4.1.2, no log differs.
- **Random models:** the models are marked if they do what a patch is about. No patch changes the order of events of a model without such a mark. The models only use resources, so they say nothing about 0003, 0004 and 0007 except that nothing else changes. This was repeated for all patches together with Python 3.9 and 3.14 (7,000 models each).
- **Speed:** the machine was busy, so the table gives the instructions executed, which hardly depend on that. Two copies of the same source differ by up to 0.2 %, and by up to 1.5 % for the preemption workload. The CPU times are in the evidence.
- **Not checked:** ruff, mypy and pyright, which SimPy uses, are not installed here. The new tests ran with Python 3.11 only. PyPy was not tried.

The scripts are in `tools/`. They need the source trees of 4.1.2 and of the patched version, for example `python tools/run_cases.py <clone>/src`.

## Not fixed

| Entry | Reason |
| --- | --- |
| 2 | An upstream test asserts the behaviour (#184 is open). The maintainers have to decide. |
| 12, documented halves of 1, 4 and 16 | Intended according to the documentation or the tests. |
| Other half of 4 | A request that becomes the first one still preempts only at the next check of the queue. It could be fixed by checking until no request can be served, but this changes the order of events of ordinary models. |
| 6, 7, 11 | The maintainers know them and answered that the caller has to deal with them. |
| 15, 18, other halves of 1 and 16 | Not part of this work. |

## What it means for simpulse

simpulse copies the behaviour of 4.1.2. If a patch is released, the logs in the table change, and simpulse has to follow for the constructs that it has. The diffs in `evidence/*/cases.diff` show the new behaviour.
