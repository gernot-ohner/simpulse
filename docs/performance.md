# Kernel performance

Measured on 30 December 2026 with Blood 0.0.28 on Apple arm64. The branch starts from
`m3-parity` at `f66a18c`. "M2" is `main` at that time.

For 1,000,000 customers in `examples/queue`, the M3 kernel executed 43 % more instructions than
M2 and took about 20 % longer. The kernel on this branch executes 15 % fewer than M2 and takes
about 40 % less time than M2.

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
blood build bench.main -o /tmp/bench && /tmp/bench fanout 5000000   # prints run_ms
```

`blood profile` reports instructions, cycles, allocations and buffer copies. Instruction counts
repeat to within 0.5 %. They cover the whole program: about 13 million are the start of the
program, and about 90 million of the queue program are its own input and check.

**Look at the cycles or the time too.** One change here saved 6 % of the instructions of the
fan-out and made it about 30 % slower (see "Taken back").

`bench/trace_tests.blood` compares a checksum of the trace, the report and the observations of
each benchmark at a small size with the value from the untuned kernel.

## Results

Instructions for 1,000,000 units, after each commit:

| state | queue | renege | fan-out |
|---|---|---|---|
| M2 (`main`) | 2.331 B | – | – |
| M3 before | 3.344 B | 5.368 B | 413.1 M |
| `0c759f2` events at the current time skip the heap | 2.658 B | 4.224 B | 416.4 M |
| `9a77920` first listener taken directly | 2.662 B | 4.224 B | 379.1 M |
| `db6a6a6` new listener written once (taken back below) | 2.666 B | 4.234 B | 356.6 M |
| `2bf8302` look for over signals only if there are any | 2.519 B | 4.094 B | 321.4 M |
| `4ab66eb` one list of newborn processes | 2.313 B | 3.914 B | 323.8 M |
| `4e6b7b5` heap entries of 40 bytes | 2.225 B | 3.770 B | 324.5 M |
| `3685d37` cheaper queue (`fifo.blood`) | 2.173 B | 3.744 B | 323.3 M |
| `7e01be7` `any_of`/`all_of` take a slice | 2.178 B | 3.533 B | 323.3 M |
| `6d15816` a new member is looked up once | 2.176 B | 3.425 B | 323.5 M |
| `e781f2e` a slot is released inline | 2.129 B | 3.403 B | 323.4 M |
| `283daaf` `next_entry` inline | 1.996 B | 3.201 B | 323.2 M |
| `77ad58f` `db6a6a6` taken back | **1.984 B** | **3.189 B** | **343.2 M** |
| change from M3 before | −41 % | −41 % | −17 % |

Two kept commits cost the fan-out a little: `0c759f2` +0.8 % and `4ab66eb` +0.7 % instructions.
Its time did not change measurably with either.

Cycles, allocations and buffer copies for 1,000,000 units:

| | queue | renege | fan-out |
|---|---|---|---|
| cycles, M2 | 631 M | – | – |
| cycles, M3 before | 743 M | 1,712 M | 60.1 M |
| cycles, now | 404 M | 838 M | 55.9 M |
| allocations, M2 | 1.00 M | – | – |
| allocations, M3 before | 1.00 M | 2.00 M | under 100 |
| allocations, now | 125 | 125 | 75 |
| buffer copies, before and now | 2 | 0 | 0 |

The two copies in the queue program are of its own input lists.

Time in ms, median of five interleaved runs. The machine was busy (load about 9 on 8 cores):

| | queue, 1 M | renege, 1 M | fan-out, 5 M |
|---|---|---|---|
| M2 | 188 | – | – |
| M3 before | 225 | 524 | 87 |
| now | 112 | 248 | 78 |

## Where the slowdown came from

From the bookkeeping of the process layer. The heap, its entries and the number of events (4,000,001
for the queue) are the same in M2 and M3. Three small models that do only one thing show what each
operation costs, in instructions and, in brackets, cycles. The process itself is included:

| | M2 | M3 before | now |
|---|---|---|---|
| hold and wake | 211 (28) | 434 (71) | 313 (47) |
| spawn and start | 488 (99) | 734 (163) | 370 (91) |
| request, grant, collect, release | 515 (96) | 1,154 (186) | 707 (102) |

- **Requests** grew most. In M2 a request was a pid in a queue. In M3 it is a record in a table, with
  a ticket and a link, that is parked with its process until the unit is collected.
- **Holds** got a ticket, a link that says who hears of them, and checks of who may wait.
- **Every wake** looked for signals that are over, in models without signals too. That alone was
  about 150 instructions for each customer of the queue, of about 1,010 that M3 had added.

Much of what this branch wins back is cost that M2 had as well: grants and releases that are due at
once went through the heap, heap entries had 56 bytes, and every step that spawned a process allocated
a list. So the queue is faster than in M2, but **a hold and a request still cost more than in M2**.

A sample of the queue program before the first change showed these functions on top, by time
(1,896 samples): `BinaryHeap.replace_slot` 23 %, `next_entry` 9 %, `memmove` 6 %, `Model.step` 6 %,
`BinaryHeap.sift_down_floyd4` 5 %. The sampler timed out for renege and fan-out on the busy machine,
so there is no such list for them. The work there was guided by the machine code and by small
experiments.

## Taken back

`db6a6a6` wrote a new listener once, with its place in the line, instead of writing it and then
looking it up again. That saved 6 % of the instructions of the fan-out. But the fan-out went from 85
to 112 ms for 5,000,000 wakes, and instructions per cycle fell. It was found only at the end, by
timing every commit, and `77ad58f` takes it back. The cause is not known. A load that has to wait
for a store of another width would fit, but that was not measured. If you cherry-pick, leave out both.

The same timing of every commit showed no other loss.

## Ideas that failed

A change had to save 2 % of the instructions of one benchmark and lose on none.

| idea | result |
|---|---|
| build the trace record in the calendar only if there is a trace | queue −0.7 %, others +0.2 %: the compiler had done most of it |
| move `cal` to the end of `Sim` | no effect |
| `@inline(never)` or `@cold` on rare paths, to win back the 0.8 % of the fan-out | only moved the loss |
| cancellable entries with slots in the lists for the current time | about −5 % and −13 %; replaced by `0c759f2` |
| keep the link of a hold in the slot table of the calendar | renege −2.0 %, but queue +0.5 % |
| `Model.step` or `Model.wake` inline | `step`: queue +7 %, renege +6 %; `wake`: no gain |
| leave `drop_member` early while a condition has members | renege −1.1 %, queue −0.7 % |
| read single fields of a condition instead of copying it | queue −0.6 %, renege +0.1 % |
| `park`, `unlink_parked`, `free_ask` and `serve` inline | queue −1.9 %, renege −0.3 % |

The work stopped after four failures in a row.

## What to try next

- The early exit in `drop_member` and the four inline helpers together. Each is small and safe,
  and just under the bar.
- Grant a free unit without putting the request into the queue first. In the queue benchmark only
  about 9 % of the requests find a free unit, so a less loaded model should be measured too.
- Do not put a granted unit into the list of its process if the process collects it in the same step.
- Find out why `db6a6a6` is slow. The answer may apply to other small records.
- Measure a model with many holds pending at once. The queue and the fan-out have only a few.
- Holds: they still cost about 100 instructions more than in M2.
