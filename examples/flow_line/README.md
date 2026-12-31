# Flow Line

Two machines in series with a small rack between them, a setter whom both need, and rework. It is the example to copy if a full buffer stops the machine before it, if a machine needs service after so many parts, or if you do not know whether your system can keep up at all.

## The question

"We make brackets. A blank comes in every 12 minutes on average. One of two lathes turns it, which takes 14 minutes, and before each part our setter sets up the lathe for 4 minutes. Then the bracket goes on a rack in front of the grinder. The rack holds three; if it is full, the bracket stays in the lathe, and the lathe stands still. Grinding takes 8 minutes. 6 of 100 brackets fail inspection and are ground again; they go back on the rack ahead of what is still in the lathes. After every 25 passes the setter has to dress the wheel, for half an hour, and that goes before the lathes. What gets our brackets out faster, a rack for six or a second setter? And sales has a customer who wants a fifth more. Can we do that?"

`blood run flow_line.main` answers:

<!-- output of: flow_line.main -->
```
Can the line keep up?

                                           as it is        rack of 6    second setter     a fifth more
load of the lathes                             0.75             0.75             0.75             0.90
load of the grinder                            0.82             0.82             0.82             0.98
load of the setters                            0.44             0.44             0.22             0.53
brackets asked for per shift                   40.0             40.0             40.0             48.0
most it can make per shift           45.68 +/- 0.05   46.42 +/- 0.04   47.50 +/- 0.05   45.68 +/- 0.05
keeps up                                        yes              yes              yes               no

The shops that keep up. Means over 100 runs of 20 weeks, with 95% intervals.

                                           as it is        rack of 6    second setter
arrival to done (min)                  76.8 +/- 1.7     74.0 +/- 1.4     64.3 +/- 1.0
lathes blocked (% of time)          2.584 +/- 0.099  0.399 +/- 0.045  4.746 +/- 0.131
lathes wait for setter (% of time)  7.748 +/- 0.073  8.784 +/- 0.086  0.099 +/- 0.004
minutes saved per bracket                                2.8 +/- 0.4     12.5 +/- 0.8

"a fifth more" does not keep up, so it has no mean time to done. After it opens empty:

                                             week 1           week 5          week 10          week 20
arrival to done that week (min)          144 +/- 12       665 +/- 49      1262 +/- 81     2479 +/- 125
blanks waiting when it ends                18 +/- 3         70 +/- 6        127 +/- 8       252 +/- 13

It is asked for 2.3 brackets a shift more than it can make, so the pile grows by about 12 blanks a week.
```

The second setter saves about four times as much time as the larger rack. The rack ends most of the blocking, but blocking was not what cost the time: the lathes wait for the setter three times as long as they stand blocked. With a second setter they are blocked more often than today, because they turn faster than the grinder takes away.

**A fifth more is too much, also with the second setter.** The shop would be asked for 48 brackets a shift. It can make 45.7, and 47.5 with a second setter. Looked at one by one, each machine could do it, the grinder just barely; together they hold each other up. There is no answer to "how long would a bracket take", because the time grows for as long as the orders keep coming.

What the customer did not say, the model assumes: blanks come at random (exponential times between them), and all work is lognormal, with a standard deviation of 50% of the mean for setups and grinding and 30% for turning and dressing. The setter finishes a setup before going to the wheel. The wheel is dressed at once when it is due, also if nobody waits. The second pass takes as long as a first one, and can fail too. A bracket on the grinder takes no place on the rack.

## Four patterns to copy

**1. A buffer that blocks the machine before it.** The part asks for a place on the rack and keeps the `Unit` of its lathe until it has one. That is all:

<!-- part of: examples/flow_line/shop.blood -->
```blood
.Turning { part, floor, lathe } => {
    // The part asks for a place and keeps its lathe. This is all it takes to block.
    sim.observe(BLOCKED, 1.0)
    sim.request_with(floor.places, pid, SECOND, false)
    Actor.Blocking { part, floor, lathe }
}
.Blocking { part, floor, lathe } => match sim.collect() {
    .Some(place) => {
        // If a place was free, this is the same moment, and the two changes cancel.
        sim.observe(BLOCKED, -1.0)
        sim.release(move lathe)
        sim.get(floor.grinder, pid)
        let pass = number_of(mut sim, floor, part, FIRST_PASS).to_u64()
        Actor.OnRack { part, pass, floor, place }
    }
    .None => Actor.Blocking { part, floor, lathe }
},
```

Here the places on the rack are a priority resource, because a bracket that has failed inspection goes ahead of the blocked lathes: it asks with a better priority. If nobody has to overtake, take a store with a limit, `m.sim.add_store(3)`: `sim.put` waits while the store is full, and the machine after it takes the parts out with `sim.get`. The puts that wait enter in the order of the calls, whatever is in them, so a store cannot let the failed bracket go first. [The porting guide](../../docs/porting-from-simpy.md#a-buffer-that-blocks-the-machine-before-it) shows both.

**2. A counter that belongs to a machine.** The wheel is dressed after every 25 passes, but a pass is made by a part, and no part knows how many there were before. So the grinder is a store with a single item. Who has the item has the grinder, and the `handle` of the item is the number of passes so far. The part that takes it adds its own pass and hands it on:

<!-- part of: examples/flow_line/shop.blood -->
```blood
// Gives the grinder back after `passes` passes. The store has room, because nobody else has the item.
priv fn free_grinder(mut sim: simpulse.Sim, pid: u64, floor: Floor, passes: u64) {
    let _ = sim.put(floor.grinder, simpulse.Item { key: 0.0, handle: passes }, pid)
}
```

When the wheel is due the item does not go back, but to a process that dresses the wheel and puts it back afterwards. If your machine is a process itself, as the mills in [job_shop](../job_shop/) are, it needs none of this: keep the counter in its state.

**3. The time that a machine is blocked.** `sim.queue_len` of the rack would count the failed brackets too. So each lathe notes `1.0` when it begins to stand still and `-1.0` when it goes on, and the minutes are added up after the run:

<!-- part of: examples/flow_line/shop.blood -->
```blood
/// The minutes from time `from` on that lathes spent blocked, or waiting for the setter, added up over
/// the lathes. `key` is `BLOCKED` or `UNSET`. Each 1.0 counts from its time to the end of the run, and
/// the -1.0 that follows takes back what was too much, so a lathe that is still blocked at the end
/// counts as well.
pub fn lathe_minutes(report: simpulse.Report, key: u64, from: f64) -> f64 {
    let sum: f64 = 0.0
    for o in report.observations {
        if o.key == key { sum += o.value * (report.now - std.num.max(o.time, from)) }
    }
    sum
}
```

**4. The load before the mean.** `answer` in `main.blood` first finds out what each shop can make, by running it with so many blanks at the door that no lathe ever waits for one (`never_short`). Only a shop that can make more than it is asked for gets a mean time. For the others the program prints how fast they fall behind. `loads` in `figures.blood` computes the load of each machine by hand; one of 1 or more would settle the matter without a run. But less than 1 does not, as the last column shows. [Experiments](../../docs/experiments.md#can-the-system-keep-up) has more about this.

## The files

- **`shop.blood`** is the model. Every part is a process. All that is random is drawn before the run, so that part 17 is the same part in every shop.
- **`figures.blood`** has the shops, the loads, and what one run measures.
- **`main.blood`** is the experiment and the text of the answer. To ask about your own shop, change `cases` there and `customers_shop` in `figures.blood`.
- **`replay.blood`** prints single runs for `independent.py`.

## How it is checked

- **`hand_tests.blood`** has four small shops worked out by hand: who is blocked and for how long, the failed part that goes first, the wheel that goes before a lathe that has waited longer. In a rougher shop, with much blocking and rework, every blank is done once or is still inside at the end, and if no more come, the shop runs empty.
- **`theory_tests.blood`** compares the model with formulas that use nothing of simpulse. With a rack without end and no setter, the line is two queues in a row: Erlang C for the lathes, and Jackson's theorem for the grinder with its rework. A line that never lacks blanks is a Markov chain with rack + 4 states, which gives the brackets per shift and the time blocked exactly. The last tests check what this page says in words.
- **`check.sh`** compares the example with `independent.py`, the same shop in plain Python with a heap and a few lists. On the same draws, all 48,218 parts of 24 runs are done at the same time in both. On random numbers of its own, it gives the 23 numbers of the answer up to chance. CI runs it.

From the repository root:

```
blood run flow_line.main
blood test flow_line
examples/flow_line/check.sh
```
