# Review of the M3 kernel

30 December 2026. Independent review; the reviewer did not write the code. Reviewed at f66a18c. The findings, the memory figures, the misuse cases, the surviving faults and the claims were checked again at 6b158b9, after the stores were merged; the long comparisons and the profile were not. SimPy 4.1.2, Blood 0.0.28. No library code was changed.

The cases are in `differential/review_cases/`: a SimPy script for each, and `review_cases_tests.blood` with the same model and SimPy's result. The tests are skipped because they fail; remove the `@skip` to see it.

## 1. Confirmed defects

**1. Going back to an inner condition that has fired is treated as going back to a dead one.** High; the store form loses an item without a word. When an outer condition is processed, an inner one that has *fired* but not been processed survives in SimPy (rule 5.11: only one "that has not fired by then never fires"). `unjoin` (`condition.blood:143`) sets `dead` on every inner condition whose outer one is over, without asking whether it is still `Open`. `is_live` then says that the process does not wait for it, although it does:

- 01: a unit that the inner condition has brought is taken back, and the run ends with `UncollectedGrant`. SimPy: the process gets the condition and the unit.
- 02: a grant between the two events wakes the process with `Granted` before `Met`. SimPy: one wake, by the condition, with the request in its value.
- 05: an item is dropped. `Met` arrives and `collect_item` gives `.None`; no error.

The cause was confirmed in a scratch copy: with `state == Open` added to that line, 01 and 02 pass, and of 20,000 random models that go back to inner conditions with requests (section 2), all 140 differences of this kind disappear. (260 differences with a dead inner condition remain, see section 2.)

**2. An interrupted process cannot go back to a part of its condition if the part is a condition.** Medium; loud. 03: interrupted in `(a & b) | c`, `sim.rejoin(inner)` is `TicketInUse` (`condition.blood:137`). SimPy waits for the inner condition. The same happens if the inner condition is used in a new one. It contradicts the comment on `Sim.rejoin` ("Going back to one member of a condition gives the condition up") and `docs/m3-design.md`, section 2 ("or use its members for another condition"), and section 6 of that document does not list it as a gap.

**3. What a condition has collected is lost if an interrupted process does not go back in the same step.** High for items, medium for units. A handler that pauses, as in `except Interrupt: yield env.timeout(1)`, and then yields the same condition works in SimPy.

- 04: `a & b` has the unit of `a`: `UncollectedGrant` in the step of the interrupt.
- 06: `get & timeout(3)` has its item: the item is dropped (`check_parked`, `model.blood:261`), the condition is met later, and `collect_item` gives `.None`; no error. From reading: a get that is served while the process pauses goes the same way (`model.blood:163`).

The comment at `model.blood:255`, "Items are dropped, as in SimPy", is wrong here: SimPy has the item in the value of the condition. The design note states the rule for units, but not that it differs from SimPy.

**4. Memory grows without bound in ordinary steady-state models.** High for long runs. See section 4. OPEN-18 names two causes; there are at least five more. The worst is SimPy's common loop `yield stop | env.timeout(1)`.

**5. A process that is ended before its start is started all the same.** Low. `m.sim.end(p, v)` after `m.spawn(..)` and before `run`: `execute` does not look at `ended` for `KIND_START`, so the step is executed. This contradicts "It is never woken again" (`interrupt.blood:79`, spec 3.5). No case file.

**6. `collect_for` takes quadratic time for one process with many units.** Low. `unlink_parked` walks a list with the newest first, so collecting in the order of the requests is the worst case. One `all_of` over n requests: 10,000 take 0.38 G instructions, 40,000 take 5.7 G, 80,000 take 22.7 G (11.5 s; the last at f66a18c).

## 2. Comparison with SimPy

- `differential/`: seeds 1 to 5,000 agree, and so do 600,000 more (f66a18c).
- A second generator, written for this review and not committed. Its processes choose at run time: random trees of `any_of` and `all_of` up to four conditions deep, with holds, signals, ends of processes, requests, fills, draws, members given twice, empty conditions, and tickets kept from earlier conditions; interrupts with all four reactions, including a pause and going back to a single member; resources of 1 to 3 units; children spawned in the run. After every wake it compares the state of all members, the level, `in_use` and `queue_len`.
- 180,000 models agree (26 million log entries). So do 23,000 with random `cancel` calls on holds, signals and conditions, and 10,000 with such calls that run in 60 segments with `run_until`. All at f66a18c; at 6b158b9 only 3,000 were run, and agree. Three constructions had to be left out: findings 1, 2 and 3.
- With requests in inner conditions that a process goes back to, 399 of 20,000 differ: 140 by finding 1; 259 because the inner condition is dead. In those SimPy waits for ever and keeps the unit, and simpulse reports the grant. That fits the documented difference on rule 2.4.

Not reached by the repository's generator, and the reason it misses 1 to 3: a request, a get or a fill inside an *inner* condition; going back to a member; going back later than in the step of the interrupt; a member that is over when the condition is made; tickets used again.

## 3. Planted faults

121 single-line faults, one at a time: ticket 15, ask 12, sim 5, model 33, signal 10, condition 27, interrupt 6, container 8, resource 5. Each was run against all tests and against 5,000 models of `differential/`.

| Caught by | Faults |
| --- | --- |
| unit tests only | 41 |
| the differential test only | 7 |
| both | 25 |
| neither | 48 |

The 48 were run again at 6b158b9. The store tests catch one of them (a result in a dead condition is parked). Three are equivalent:

- A hold leaves its condition before it counts for it: `settle` changes nothing that `member_happened` reads unless the condition is over or dead, and then nothing is counted.
- `settle` does not mark a dead condition: it has no members left, so nothing can meet it.
- Releases make events while the model is closing: nobody executes them.

The other 44 are gaps. An asterisk marks those that the second generator catches.

**Changes behaviour (35)**

| File | Fault |
| --- | --- |
| ticket | `cancel` refuses a wait for a signal that is over |
| ticket | `rejoin` is allowed after `end` |
| ticket | `rejoin` of a wait for a signal that is over returns `false` * |
| ticket | `rejoin` of a wait that was not broken off goes to the end of the line |
| ticket | `rejoin` of a member of a live condition takes it out |
| ticket | `is_over` ignores the serial number of an ask * |
| ticket | `is_over` ignores the serial number of a condition * |
| ticket | `is_parked` ignores the serial number * |
| ticket | `is_due` ignores the serial number |
| ask | `cancel_ask` ignores the serial number * |
| ask | `leave_ask` ignores the serial number |
| ask | `unlink_parked` cuts off the rest of the list * |
| model | a wait made outside a step for a signal that is over is never served |
| model | a signal goes on waking after a model error |
| model | an inner condition that was cancelled after it fired counts for the outer one |
| model | a wait for a signal that is over wakes a process that ended in the same step |
| model | `check_parked` looks at the newest ask only |
| model | `unfinished` counts abandoned waits for signals |
| model | `unfinished` counts abandoned conditions |
| model | `unfinished` misses a condition that has fired |
| model | `unfinished` counts ended processes |
| model | `unfinished` misses a pending interrupt |
| signal | a signal that is over can be fired again |
| signal | `await_end` accepts a pid one too large |
| interrupt | `interrupt` accepts a pid one too large |
| condition | `any_of` with exactly one member that is over is never met * |
| condition | a condition whose member was taken may be a member of another |
| condition | a unit put into a condition can still be taken with `collect()` |
| condition | a wait for a signal keeps its place in the line when it joins a condition * |
| condition | an inner condition may leave an outer one that has fired |
| condition | members of a dead condition cannot be used * |
| condition | `is_live` ignores `dead` (with this fault, cases 01 and 02 pass) |
| condition | an outer condition cancelled after it fired does not kill the inner ones |
| resource | `collect_for` accepts the ticket of another process |
| resource | `collect_for` makes a `Unit` out of an operation on a container |

**Keeps records for ever, results unchanged (9)**: a hold, or a signal, in a condition is not taken off it; a met condition is not settled; listeners of signals that were over are not freed *; a cancelled listener stays a member; `unjoin` does not lower the member count; an inner condition that is over is not dropped from the outer one; a cancelled condition is not settled; a cancelled request at the head of its queue is not freed. The test "conditions copy no buffer and their records are used again" sees one path only.

Every fault in `container.blood` was caught.

## 4. Memory

Peak resident memory of one looping process, 100,000 and 1,000,000 iterations. The peak includes the doubling of the lists; the records are 48 bytes for a condition or an ask, 56 for a listener, 32 for a signal or for what the kernel knows of a process.

| Loop | 100,000 | 1,000,000 | In OPEN-18 |
| --- | --- | --- | --- |
| `hold` | 1.6 MB | 1.6 MB | |
| `any_of([wait(s), hold(1)])`, `s` not fired | 23.9 MB | 213.1 MB | no |
| the same with `cancel` of the lost wait | 1.6 MB | 1.6 MB | |
| `wait(s)`, interrupted each time | 12.9 MB | 114.8 MB | no |
| `await_end(p)`, interrupted each time | 12.9 MB | 114.8 MB | no |
| a condition whose members are cancelled, and not the condition | 11.3 MB | 98.7 MB | no |
| an inner condition that dies | 11.3 MB | 98.7 MB | yes |
| a draw cancelled behind one that blocks the queue | 12.6 MB | 100.0 MB | in part: it says requests |
| a request cancelled while the unit is not released | 12.5 MB | 100.1 MB | yes |
| a hold of 10^9 cancelled at once | 12.9 MB | 114.8 MB | no |
| `add_signal` and `fire` each time | 8.2 MB | 66.4 MB | no |
| a process spawned and ended each time | 25.3 MB | 214.5 MB | no |

SimPy runs the second line with 21 MB for 1,000 and for 300,000 iterations: a condition takes itself off its operands when it is processed. Nothing in the documents tells a model author to cancel the wait that lost.

1,000,000 processes waiting for one signal: 337 MB, 0.3 s, no fault.

## 5. Misuse

Silently wrong:

- A ticket of another `Sim` is accepted if slot and number agree, which they do in models built alike: `m2.sim.cancel(t1)` returned `true` and removed the hold of `m2`. A ticket of an ask with no such slot traps with `bounds_check` instead.
- A process that holds a request and a time limit and does not cancel the limit after the grant: the old `Held` ends its service. In the test a service of 5 ended at 2. The example in spec 3.5 has the same form, `.Serving { unit } => release`, whatever the wake.
- `hold` in `close` is accepted and never happens.

Stops with a trap and not a `ModelError`: a `ResourceId` that does not exist, and `has_ended` of an unknown pid. From reading, `ContainerId` and `end_value` as well. An unknown signal is a `ModelError`.

Handled: stale tickets after a slot is used again (serial numbers), and NaN, negative and infinite delays (`BadDelay`; SimPy accepts infinity). Serial numbers and epochs are 64 bits wide and cannot overflow in practice. Nothing can be called after `Model.finish`, which consumes the model.

## 6. Claims in the documents

False, incomplete or stale at 6b158b9:

| Claim | Found |
| --- | --- |
| m3-design 2: a dead condition "keeps its record of 72 bytes" | 48 bytes (`std.mem.size_of`) |
| spec, OPEN-18: a long run grows by dead conditions and cancelled requests | at least five more causes (section 4) |
| `Sim.rejoin`, m3-design 2: a member can be waited for alone or used again | not if it is a condition (finding 2) |
| m3-design 2: after an interrupt a process "may go back to it with `rejoin`" | only in the same step if a unit has arrived; an item is lost (finding 3) |
| `model.blood:255`: items are dropped "as in SimPy" | SimPy keeps them in the value (06) |
| m3-design 6 lists the gaps | findings 2 and 3 are missing |
| `Sim.end`, spec 3.5: an ended process is never woken again | finding 5 |
| m3-design 3: trace kinds 1 to 7 | there are 12 |
| spec 4.8, table of planted faults, "on 5,000 models" | the rows from before the stores were not counted again when the generator changed. All 11 that were repeated differ; see below |

| Fault of spec 4.8 | Stated | Now |
| --- | --- | --- |
| `cancel` of a queued request makes a release event | 12 | 24 |
| `leave` of a queued request makes no release event | 15 | 25 |
| An interrupt is a normal event | 2,865 | 2,218 |
| Interrupts are delivered last first | 623 | 754 |
| Going back to a signal keeps the place in the line | 54 | 41 |
| The event of a signal is urgent | 630 | 1,174 |
| Waiting for a signal that is over never ends | 3,206 | 3,498 |
| The event of a condition is urgent | 3,373 | 5,000 |
| An inner condition outlives the outer one | 315 | 272 |
| Container: a fill fits only if there is more room than it needs | 1,782 | 1,691 |
| Container: the event of an operation scans no queue | 1,080 | 1,069 |

Not verifiable here: spec 3.5, "1,000,000 take 128 ms". Three runs took 240 to 250 ms under a load of about 40, which says nothing about a quiet machine. The figure should be measured again, because the run now takes 43% more instructions than on `main`.

True: 372 library tests and 22 in the differential package pass, and there are 4 and 12 in the example and `web/lab` (counted, not run); 114 SimPy cases, all as recorded; the level of 1.7000000000000002 (1.7, 0.6, 1.1); `machines.py` and `machine_tests.blood` give the same times; a cancelled hold changes the place of no other event; a ticket given twice counts as in SimPy.

## 7. Speed

`examples/queue`, 1,000,000 customers. `blood profile`, median of 6 runs:

| | main (021663b) | f66a18c | |
| --- | --- | --- | --- |
| instructions | 2.330 G | 3.342 G | +43% |
| cycles | 652 M | 768 M | +18% |
| resident memory | 146 MiB | 193 MiB | +33% |

a1517fa takes 3.33 G and 6b158b9 3.36 G (`/usr/bin/time -l`). "About 20% slower" is right for cycles; the instruction count rose by more than twice as much.

Small loops: a hold and its wake cost 209 instructions on `main` and 404 now; a request with its grant, `collect` and `release` 510 and 1,075; a spawn with its start about 1,440 and 1,630. For each customer that is about 390 more for two holds, 565 for the request and 180 for the start, 1,135 in all against a measured increase of 1,012: enough to explain it, but an estimate.

`blood profile` gives instructions for the whole program only, and its sampler worked once and then timed out. So the three functions come from the loops and from taking code out, not from a count for each function:

1. `Model.execute_grant`, with the record of the ask that it and `Sim.request` keep (`new_ask`, `park`, `unpark`, `free_ask`): more than half. The list of parked asks alone is 102 M.
2. `Model.wake`, now `step` and `wake_ready`: `wake_ready` alone is 145 M, 36 for every wake, and finds nothing in this model. `Wake` is 64 bytes.
3. `Sim.hold`, with the check in `Model.execute`: `hold_links` is 81 M.

Taking out these three pieces, the checks in `may_wait` (21 M) and the branches for priorities (27 M) saves 412 M of the 1,012 M. The rest was not traced to single lines.

## 8. Not done

- `priority.blood`, `store.blood`, `pyheap.blood`, `web/` and `examples/` were out of scope. Stores appear only in cases 05 and 06; the second generator has neither stores nor priorities.
- The faults were planted at f66a18c. The 73 that were caught there were not run again at 6b158b9.
- Instructions for each function.
- Findings 4 to 6 and the misuse cases have no committed reproduction; the programs were scratch files.
