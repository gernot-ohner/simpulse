# Kernel performance

Measured on 30 December 2026 with Blood 0.0.28 on Apple arm64. The optimisations were made on the
branch `kernel-speed`, which starts from `m3-parity` at `081eecc`, before the stores and before the
fixes of two reviews. They are now merged with the kernel that has both. In this document "main" is
`2d28092`, that kernel without the optimisations; "branch" is `kernel-speed` by itself; "merged" is
`5d1db29`; and "now" is `95e4073`, which has one more change. "M2" is the kernel before M3, with
figures measured when the branch was made.

For 1,000,000 customers in `examples/queue` the kernel executes 38 % fewer instructions than main and
10 % fewer than M2, and takes about 120 ms where main takes about 260. Since then the customers of the
example end when they leave; see "Processes that end".

## Benchmarks

| name | what it does | unit |
|---|---|---|
| queue | `examples/queue`: requests, holds, releases, spawns | customers |
| renege | `bench/renege.blood`: `any_of` over a request and a hold; about half of the customers give up | customers |
| fan-out | `bench/fanout.blood`: one process fires a signal that 1,000 others wait for, again and again | wakes |

```sh
blood profile queue.main --no-checksum -- 1000000
blood profile bench.main --no-checksum -- renege 1000000
blood profile bench.main --no-checksum -- fanout 1000000
blood profile bench.single.main --no-checksum -- hold 1000000      # or spawn, request
blood build bench.main -o /tmp/bench && /tmp/bench fanout 5000000   # prints run_ms
```

`blood profile` reports instructions, cycles, allocations and buffer copies. Instruction counts
repeat to within 0.5 %, and are a little higher if the machine is busy. They cover the whole program:
about 13 million are the start of the program, and about 90 million of the queue program are its own
input and check.

**Look at the cycles or the time too.** One change here saved 6 % of the instructions of the
fan-out and made it about 30 % slower (see "Taken back").

`bench/trace_tests.blood` compares a checksum of the trace, the report and the observations of
each benchmark at a small size with the value from the untuned kernel. The numbers were recorded at
`081eecc`. Main gives the same ones: its fixes do not touch what these three models do. The queue there is
a copy of the example as it was, whose customers do not end. A second test compares the example with it.

## Results

Instructions for 1,000,000 units:

| state | queue | renege | fan-out |
|---|---|---|---|
| M2 | 2.331 B | – | – |
| main | 3.411 B | 5.790 B | 436.2 M |
| merged | 2.227 B | 3.629 B | 371.2 M |
| now | **2.102 B** | **3.634 B** | **371.3 M** |
| change from main | −38 % | −37 % | −15 % |
| for comparison: the branch, without the fixes | 1.980 B | 3.188 B | 343.1 M |

Cycles, allocations and buffer copies:

| | queue | renege | fan-out |
|---|---|---|---|
| cycles, M2 | 631 M | – | – |
| cycles, main | 849 M | 1,807 M | 65.2 M |
| cycles, now | 414 M | 892 M | 60.4 M |
| allocations, main | 1.00 M | 2.00 M | 97 |
| allocations, now | 125 | 124 | 75 |
| buffer copies, main and now | 2 | 0 | 0 |

The two copies in the queue program are of its own input lists.

Time in ms, median of five interleaved runs, at a load of about 3.5 on 8 cores:

| | queue, 1 M | renege, 1 M | fan-out, 5 M |
|---|---|---|---|
| main | 261 | 560 | 96 |
| merged | 130 | 270 | 87 |
| now | 120 | 271 | 88 |

M2 took 188 ms for the queue, on another occasion and a busier machine.

### What each commit gave

Instructions for 1,000,000 units after each commit, measured on the branch, whose base executed less
than main does. The steps were not measured one by one on the merged kernel.

| state | queue | renege | fan-out |
|---|---|---|---|
| base `081eecc` | 3.344 B | 5.368 B | 413.1 M |
| `7ce8671` events at the current time skip the heap | 2.658 B | 4.224 B | 416.4 M |
| `5e663a1` first listener taken directly | 2.662 B | 4.224 B | 379.1 M |
| `699236a` new listener written once (taken back below) | 2.666 B | 4.234 B | 356.6 M |
| `1081b8a` look for over signals only if there are any | 2.519 B | 4.094 B | 321.4 M |
| `d2e4886` one list of newborn processes | 2.313 B | 3.914 B | 323.8 M |
| `f59c8eb` heap entries of 40 bytes | 2.225 B | 3.770 B | 324.5 M |
| `44af042` cheaper queue (`fifo.blood`) | 2.173 B | 3.744 B | 323.3 M |
| `a6d3eff` `any_of`/`all_of` take a slice | 2.178 B | 3.533 B | 323.3 M |
| `4e88e79` a new member is looked up once | 2.176 B | 3.425 B | 323.5 M |
| `bc51a28` a slot is released inline | 2.129 B | 3.403 B | 323.4 M |
| `e194c47` `next_entry` inline | 1.996 B | 3.201 B | 323.2 M |
| `87d6d81` `699236a` taken back | **1.984 B** | **3.189 B** | **343.2 M** |
| change from the base | −41 % | −41 % | −17 % |

Two kept commits cost the fan-out a little: `7ce8671` +0.8 % and `d2e4886` +0.7 % instructions.
Its time did not change measurably with either.

## The merge

All of these are in the merged kernel. Most went in as they were. Written again for the new code:

- **First listener taken directly** (`5e663a1`). The listener is taken off the head of the line in
  the same way. The ticket in the news is now that of the first listener of the wait
  (`Listener.home`), because a wait can have several.
- **A new member is looked up once** (`4e88e79`). `new_group` finds out whether a wait is over and
  tells `enlist`, as before. The other half of the commit handed the link to `unjoin`, a function
  that the fixes have removed, so it has no counterpart.

Nothing was dropped, except that `699236a` stays taken back. The new code of the fixes (`strike`,
`leave_ask`, the stores and the containers) makes its events with `post` too, by way of `serve`,
`announce_release` and `preempt_user`.

One change was made after the merge:

- **The result of a container or a store out of line** (`95e4073`). With the stores, the compiler
  had put `execute_result` and much of what it calls into `Model.execute`, whose frame was 976 bytes
  with about 200 spills, on the way of every event. With `@inline(never)` the queue went from 2.227
  to 2.104 B (−5.5 %).
  The others stayed within the 0.5 % to which the measurement repeats.

## What the operations cost

Three small models that do only one thing show the cost of each operation, in instructions and, in
brackets, cycles. The process itself is included, the start of the program is not
(`bench/single/main.blood`):

| | base `081eecc` | main | merged | now | branch |
|---|---|---|---|---|---|
| hold and wake | 417 (65) | 411 (89) | 354 (55) | 328 (49) | 294 (43) |
| spawn and start | 680 (131) | 716 (169) | 386 (88) | 360 (82) | 316 (75) |
| request, grant, collect, release | 1,117 (176) | 1,132 (239) | 790 (117) | 730 (102) | 701 (102) |

An earlier version of this document had such a table with M2 in it, made with other test programs that
were not kept: 211 instructions for a hold, 488 for a spawn and 515 for a request, where `081eecc` had
434, 734 and 1,154 in the same programs. So a spawn costs less than in M2, but **a hold and a
request still cost more**: in M2 a request was a pid in a queue, and now it is a record in a table,
with a ticket and a link, that is parked with its process until the unit is collected. A hold got a
ticket, a link that says who hears of it, and checks of who may wait.

### What the fixes added

The kernel executes more than the branch did: about 120 instructions for each customer of the queue and
about 450 for each customer of renege, half of whom give up. Samples of both
with 5 M customers show where they went, roughly (500 and 1,100 samples). No single function stands
out:

- Asks: `new_ask`, `park`, `unlink_parked`, `unpark`, `free_ask`, `put_before` and `leave_conditions`
  together are about 9 % of the time of the queue, and were about 4 % on the branch. The lists of
  parked and kept asks are doubly linked, and a freed ask leaves its conditions.
- Conditions: `new_group`, `settle`, `tell_conditions`, `leave_conditions`, `owns`, `is_over`, `joined`
  and `set_link` together are about 12 % of the time of renege. The functions with the same work were
  about 9 % on the branch.
- `Life` grew from 32 to 48 bytes for `kept` and `lost`. That is part of the cost of a spawn, and of
  the memory: 1,000,000 spawns take 156 MB instead of 126.
- The checks of resource ids do not show up in the samples. They are inline, so a small cost would be
  hidden in their callers.

## Records that are used again

Measured on the branch `bounded-memory`, which starts from `355ec41`, the kernel that is "now" above.
How it works is in `docs/m3-design.md`, section 7.

Memory of the whole program after 1,000,000 rounds of a loop, in MB (largest resident size; a program
that does nothing takes 1.6):

| in each round | `355ec41` | now | after 10,000,000 |
|---|---|---|---|
| a process is spawned and ends | 248.2 | 88.0 | 862 |
| the same, and the process type `closes_quietly` | 248.2 | 2.2 | 3.1 |
| `any_of([wait(s), hold(1)])`, and `s` never fires | 229.5 | 1.8 | 1.9 |
| a `wait` is interrupted | 132.0 | 1.8 | 1.9 |
| an `await_end` is interrupted | 132.0 | 1.8 | 1.9 |
| a long hold is cancelled at once | 82.6 | 1.7 | 1.7 |
| a condition whose members are cancelled | 98.7 | 1.8 | 1.9 |
| `add_signal` and `fire`, always with the same value | 66.4 | 1.9 | 2.2 |
| the same, each with a value of its own | 66.5 | 12.9 | 110.7 |
| `any_of([all_of([wait(s), wait(s)]), hold(1)])` | 458.9 | 2.3 | 14.4 |
| a request behind a blocked one is cancelled | 116.9 | 1.7 | 1.7 |

The 88 MB are the last states of the processes, which `Model.finish` has to close: 88 bytes each in this
program. The loop with two conditions keeps up to two bits for each condition and one for each wait.
A long hold took 115 MB in the review of M3; the calendar of the speed work had brought that to 82.6.

The benchmarks, for 1,000,000 units (`blood profile`, both measured in one session):

| | instructions, `355ec41` | now | change | allocations | cycles |
|---|---|---|---|---|---|
| queue | 2.103 B | 2.088 B | −0.7 % | 125, 125 | 424 M, 417 M |
| renege | 3.660 B | 3.640 B | −0.5 % | 124, 124 | 954 M, 920 M |
| fan-out | 371.8 M | 357.5 M | −3.8 % | 75, 77 | 62.7 M, 52.7 M |
| single: hold | 341.1 M | 319.3 M | −6.4 % | 9, 9 | 54.1 M, 53.1 M |
| single: spawn | 373.5 M | 372.1 M | −0.4 % | 42, 42 | 90.5 M, 84.4 M |
| single: request | 743.2 M | 747.5 M | +0.6 % | 10, 10 | 108.6 M, 114.0 M |

No process ends in these models, so they do not show what it costs to use the record of a process or a
signal again. The loops above do. Millions of instructions for 1,000,000 rounds, and seconds for 3,000,000
(median of 7):

| loop | instructions, `355ec41` | now | time | now |
|---|---|---|---|---|
| spawned and ends | 1,768 | 2,422 | 0.27 | 0.42 |
| `any_of([wait(s), hold(1)])` | 1,707 | 1,954 | 0.23 | 0.26 |
| interrupted `wait` | 1,031 | 1,209 | 0.17 | 0.16 |
| interrupted `await_end` | 1,081 | 1,282 | 0.18 | 0.17 |
| cancelled hold | 2,437 | 825 | 0.58 | 0.11 |
| condition without members | 1,293 | 1,280 | 0.18 | 0.18 |
| `add_signal` and `fire` | 689 | 724 | 0.09 | 0.12 |
| two conditions | 2,757 | 3,598 | 0.38 | 0.50 |

**So a model in which many processes end pays about 650 instructions more for each of them** once the
first 256 have gone: the search, moving the state away, and one more look for each access.

The next section has newer numbers for the first loop.

## Processes that end

Measured on 31 December 2026 on the branch `lab-engine`, which starts from `2ddef4f`, the kernel of the
section above ("before"). The customers of `examples/queue` and of the live lab call `sim.end` now, and
their types say `closes_quietly`. For 1,000,000 customers of the example, median of nine runs:

| | time | peak memory |
|---|---|---|
| before; customers never end | 111 ms | 220.4 MB |
| customers end, the same kernel | 186 ms | 92.8 MB |
| customers end, the kernel now | 127 ms | 92.8 MB |
| customers never end, the kernel now | 109 ms | – |

The README gives 126 to 128 ms, the fastest and the slowest of the nine runs in the third row: a release build on an
Apple M1 Pro. SimPy 4.1.2 took 5,547 ms for the same model on the same inputs (`spike/simpy/gg1.py`, 30 December
2026), with identical results. `gg1.py` calls `env.step()` from a loop of its own to count the events;
driven by SimPy's own `env.run()` (`spike/simpy/gg1_run.py`), the same model took 5,868 ms where `gg1.py` took
5,988 ms (medians of five in one session, 31 December 2026), so that loop costs SimPy about 2 percent. Most of the memory is for the inputs and the waiting times. This is one model on one
machine; [section 3.3 of the spec](spec.md#33-kernel-in-two-layers) has the details.

An end is one more event and one more record for each customer. The rest of the loss was in the kernel, and
these changes took most of it away:

- An end that nobody waits for is told in `Model.execute` itself.
- `Sim.end` looks up the record of its process only once. `park` and `unlink_parked` do so
  once too.
- `Sim.parked` counts the asks that nobody has collected. It is almost always 0 after a step, and then the
  record of the process is not looked at.
- `may_wait` is done at once if the process that asks is the one whose step it is.
- A record of a process that is used again keeps its place in `Sim.ends`. There was a free list.
- The search for pages that are over looks through the lists directly.

Instructions, before and now:

| | before | now | change |
|---|---|---|---|
| queue as it was, customers never end | 2.090 B | 2.010 B | −3.8 % |
| queue, customers end | – | 2.533 B | |
| renege | 3.640 B | 3.547 B | −2.6 % |
| fan-out | 356.4 M | 341.4 M | −4.2 % |
| single: hold | 319.0 M | 322.9 M | +1.2 % |
| single: spawn | 371.7 M | 355.6 M | −4.3 % |
| single: request | 746.9 M | 731.9 M | −2.0 % |
| a process is spawned and ends, for each | 2,407 | 1,816 | −25 % |

What is left is the event itself, and one look into the table of pages for each access to a process.

## In the browser

The engine of the live lab grew from 71,132 to 121,842 bytes with the records that are used again, and a run
of 1,000,000 customers with 3 servers went from 321 to 363 ms (medians, `node`, the builds taking turns).
Native programs did not get slower.

**Time.** The work is the same. With `--lto full` the engine from before takes 306 ms and the one after it
311. So the loss came from the limits of the default, thin LTO (see "What the compiler puts inline"): the new
code went over them, and small functions on the way of every event became calls. The lab has been built with
`--opt 2 --lto full` since then; its build script is in the page's repository. For the engine of today:

| flags | bytes | 3 servers | 64 servers |
|---|---|---|---|
| none (`--opt 3`, thin) | 110,614 | 390 ms | 578 ms |
| `--opt 2 --lto full` | 96,969 | 337 ms | 525 ms |
| `--opt 3 --lto full` | 99,850 | 338 ms | 525 ms |
| `--opt s --lto full` | 80,456 | 455 ms | 704 ms |

**Size.** By commit: `bf98c0a` (asks) +22.8 KB, `b5e7084` (signals and conditions) +2.6, `c94a72b` (pages of
signals) +0.9, `11d5c43` (processes) +23.2, `5b6064c` +1.1. The search for asks was the largest single piece.
Any request can start it, and it goes through the queues of all kinds, so a model with nothing but a resource
got the code for containers and stores. Much of that was `std.VecDeque`, which turns a list round, once for
each type in it. Containers and stores have the kernel's own `Fifo` for their queues now, and the search moves
the entries inside its list.

## What the compiler puts inline

Small functions on the way of every event have `@inline(always)` now. Without it the instruction count of
renege changed by up to 5 % after edits that had nothing to do with it. The compiler splits a program into
parts, and a function can be put inline in another part only if its body is copied there. There is a limit to
what is copied. What is beyond it is called, `@inline(always)` or not. So more hints are not better: with a
few too many, the loop that executes the events lost five small functions and renege rose by 4 %. What
helped was to take hints from functions that are not on the way, and to write out the innermost ones by hand
(`next_entry`). If a count jumps after a harmless change, look for calls to small functions in the loop first.

**Do not put a function value into `Sim`.** With a field of a function type in it, no function that takes a
`Sim` is copied into another part at all. A list of functions that sweep the queues of the kinds in use
made the engine of the lab 17 KB smaller (before `Fifo`, see above), but the queue and the request loop rose by
about 10 %, renege by 14 % and the fan-out by 23 %.

## Taken back

`699236a` wrote a new listener once, with its place in the line, instead of writing it and then
looking it up again. That saved 6 % of the instructions of the fan-out. But the fan-out went from 85
to 112 ms for 5,000,000 wakes, and instructions per cycle fell. It was found only at the end, by
timing every commit, and `87d6d81` takes it back. The cause is not known. A load that has to wait
for a store of another width would fit, but that was not measured. If you cherry-pick, leave out both.

The same timing of every commit showed no other loss.

## Ideas that failed

A change had to save 2 % of the instructions of one benchmark and lose on none.

On the merged kernel:

| idea | result |
|---|---|
| `execute_struck`, `execute_grant`, `execute_signal`, `execute_met` or `wake_ready` out of line too | nothing beyond `execute_result`, renege up to +1 % |
| `enlist`: a wait that is in no condition yet gets its link without `tidy` and `joined` | renege −1.8 % (seven interleaved runs), others 0 |
| `enlist`: ask what a wait has brought only if it is over | no effect |
| `Model.run` and `Model.finish` out of line | queue −0.6 %, renege −0.6 % |
| `ear_of`, `tell_conditions`, `leave_conditions`: a short way for one condition; `drop_member` leaves early | no effect |

The work stopped there, after more than three failures in a row. On the branch:

| idea | result |
|---|---|
| build the trace record in the calendar only if there is a trace | queue −0.7 %, others +0.2 %: the compiler had done most of it |
| move `cal` to the end of `Sim` | no effect |
| `@inline(never)` or `@cold` on rare paths, to win back the 0.8 % of the fan-out | only moved the loss |
| cancellable entries with slots in the lists for the current time | about −5 % and −13 %; replaced by `7ce8671` |
| keep the link of a hold in the slot table of the calendar | renege −2.0 %, but queue +0.5 % |
| `Model.step` or `Model.wake` inline | `step`: queue +7 %, renege +6 %; `wake`: no gain |
| leave `drop_member` early while a condition has members | renege −1.1 %, queue −0.7 % |
| read single fields of a condition instead of copying it | queue −0.6 %, renege +0.1 % |
| `park`, `unlink_parked`, `free_ask` and `serve` inline | queue −1.9 %, renege −0.3 % |

The work stopped after four failures in a row.

## What to try next

- The short way in `enlist`, `Model.run` out of line, and the four inline helpers of the last table
  together. Each is small and safe, and just under the bar.
- Make `Life` smaller again. `lost` is gone; `kept` is rarely used and could be in a table of its own.
- Remember where the page of the latest processes is, so that most accesses need no look into the table of
  pages. A guess is 10 of the 337 ms of the lab, at the price of one more thing to keep right.
- The code for the queues of containers, stores and priorities is still in every program that makes a request.
  Sweeping a queue when one of its entries is cancelled, and not from `more_asks`, would take it out.
- Grant a free unit without putting the request into the queue first. In the queue benchmark only
  about 9 % of the requests find a free unit, so a less loaded model should be measured too.
- Do not put a granted unit into the list of its process if the process collects it in the same step.
- Find out why `699236a` is slow. The answer may apply to other small records.
- Measure a model with many holds pending at once. The queue and the fan-out have only a few.

## Open points

- **`Calendar.now` can be written.** It is a public field. The events that `post` makes carry no time:
  they are at the current time, so whoever writes `now` while there are any moves them, and they no
  longer come in the right order with the events of the heap. No program outside the library can get
  there: `post` is private, only `Sim` uses it, and the compiler refuses a write to `sim.cal` from
  another package (`sealed_field_write`, verified). Inside the library only `next_entry` may move the
  clock; `Model.finish` sets it back when the event list has been emptied. A private field with a
  function to read it would settle this, but it changes the public interface.
- **What the optimisations assume about slots.** An event made with `post` cannot be cancelled and
  names its ask, condition, signal, resource or process by index alone. That record must not be used
  for anything else before the event has been executed. The searches for records keep to that; see
  `docs/m3-design.md`, section 7, "What a search leaves alone".
