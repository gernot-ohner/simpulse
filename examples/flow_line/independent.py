"""The line of README.md without simpulse or SimPy, to check what the example computes.

    blood run flow_line.replay.main | python3 -I examples/flow_line/independent.py replay
    blood run flow_line.main | python3 -I examples/flow_line/independent.py table [RUNS]

`replay` runs the shop on the numbers that simpulse drew: every part has to be done in the same order
and at the same time. `table` runs it on Python's own random numbers, so the two agree up to chance:
every number has to lie within 4 standard errors of the one computed here. Both sides have fixed
seeds, so the result is the same every time. Needs only the standard library.

There are no processes here: a heap of things that finish, a list for each place where parts can be,
and after each event a loop that starts whatever can start.
"""
import heapq
import math
import random
import re
import statistics
import sys
from collections import deque

SHIFT, WEEK = 480.0, 2400.0
WARM_UP, END, START = 4 * WEEK, 24 * WEEK, 20 * WEEK
WEEKS = [1, 5, 10, 20]
NEVER = 1e12
# Setters, places on the rack, minutes between blanks: the columns of the table.
SHOPS = {'as it is': (1, 3, 12.0), 'rack of 6': (1, 6, 12.0), 'second setter': (2, 3, 12.0), 'a fifth more': (1, 3, 10.0)}


def simulate(lathes, setters, rack, dress_every, stop, blanks, dressings):
    """`blanks` has (arrival, setup, turn, [grinding passes]). Returns the parts done as (time, number), and
    the lists of (from, to) in which lathes were blocked, lathes waited for the setter, and blanks waited."""
    events = [(blank[0], n, 'arrival', n) for n, blank in enumerate(blanks)]
    heapq.heapify(events)
    count = len(events)
    waiting, unset, blocked, failed, on_rack = deque(), deque(), deque(), deque(), deque()
    since = {}
    spans = {'blocked': [], 'unset': [], 'waiting': []}
    grinder_free, wheel_due = True, False
    ground = dressed = 0
    passes_done = [0] * len(blanks)
    done = []

    def later(now, minutes, what, n):
        nonlocal count
        count += 1
        heapq.heappush(events, (now + minutes, count, what, n))

    def leave(queue, name, now):
        n = queue.popleft()
        spans[name].append((since[n], now))
        since[n] = now
        return n

    while events and events[0][0] < stop:
        now, _, what, n = heapq.heappop(events)
        if what == 'arrival':
            waiting.append(n)
            since[n] = now
        elif what == 'set up':
            setters += 1
            later(now, blanks[n][2], 'turned', n)
        elif what == 'turned':
            blocked.append(n)
            since[n] = now
        elif what == 'ground':
            ground += 1
            passes_done[n] += 1
            if passes_done[n] < len(blanks[n][3]):
                failed.append(n)
            else:
                done.append((now, n))
            if ground % dress_every == 0:
                wheel_due = True
            else:
                grinder_free = True
        elif what == 'dressed':
            setters += 1
            grinder_free = True
        # One thing at a time, the most urgent first, until nothing more can start.
        while True:
            if grinder_free and on_rack:
                n = on_rack.popleft()
                grinder_free = False
                later(now, blanks[n][3][passes_done[n]], 'ground', n)
            elif failed and len(on_rack) < rack:
                on_rack.append(failed.popleft())
            elif blocked and len(on_rack) < rack:
                on_rack.append(leave(blocked, 'blocked', now))
                lathes += 1
            elif lathes and waiting:
                unset.append(leave(waiting, 'waiting', now))
                lathes -= 1
            elif setters and wheel_due:
                wheel_due = False
                setters -= 1
                later(now, dressings[dressed], 'dressed', None)
                dressed += 1
            elif setters and unset:
                n = leave(unset, 'unset', now)
                setters -= 1
                later(now, blanks[n][1], 'set up', n)
            else:
                break
    for name, queue in (('blocked', blocked), ('unset', unset), ('waiting', waiting)):
        spans[name] += [(since[n], math.inf) for n in queue]
    return done, spans


def minutes(spans, start, stop):
    return sum(min(b, stop) - max(a, start) for a, b in spans if b > start)


def replay():
    runs = []
    for line in sys.stdin:
        name, *words = line.split()
        numbers = [float(w) for w in words]
        if name == 'shop':
            runs.append({'shop': numbers, 'blanks': []})
        elif name == 'blank':
            runs[-1]['blanks'].append((*numbers, []))
        elif name == 'passes':
            runs[-1]['blanks'][-1][3].extend(numbers)
        else:
            runs[-1][name] = numbers
    if not runs:
        sys.exit('no runs to compare')
    parts = blocked = 0
    for i, run in enumerate(runs):
        lathes, setters, rack, dress_every, stop = run['shop']
        done, spans = simulate(int(lathes), int(setters), int(rack), int(dress_every), stop, run['blanks'], run['dressings'])
        if [n for _, n in done] != run['number']:
            sys.exit(f'run {i}: another order or number of parts')
        worst = max(abs(time - other) for (time, _), other in zip(done, run['done']))
        if worst > 1e-6:
            sys.exit(f'run {i}: a part is done {worst} minutes apart')
        for name in ('blocked', 'unset'):
            own = minutes(spans[name], 0.0, stop)
            if abs(own - run[name][0]) > 1e-4:
                sys.exit(f'run {i}: {name} for {run[name][0]} minutes, and here for {own}')
        if sum(b == math.inf for _, b in spans['waiting']) != run['waiting'][0]:
            sys.exit(f'run {i}: another number of blanks waits at the end')
        parts += len(done)
        blocked += sum(b > a for a, b in spans['blocked'])
    print(f'{len(runs)} runs: all {parts} parts are done at the same time in both programs, and lathes were blocked {blocked} times')


def lognormal(mean, spread):
    variance = math.log(1 + spread * spread)
    return math.log(mean) - variance / 2, math.sqrt(variance)


SETUP, TURN, GRIND, DRESS = lognormal(4, 0.5), lognormal(14, 0.3), lognormal(8, 0.5), lognormal(30, 0.3)
FAIL_SHARE, DRESS_EVERY, LATHES = 0.06, 25, 2


def draw(gap, stock, stop, seed):
    # A generator for each source of randomness, so that part n is the same in every shop.
    gaps, setups, turns, grinds, fails, dressings = (random.Random(f'{seed} {name}') for name in ('gap', 'setup', 'turn', 'grind', 'fail', 'dress'))
    arrivals, time = [0.0] * stock, 0.0
    while gap < NEVER and (time := time + gaps.expovariate(1 / gap)) < stop:
        arrivals.append(time)
    blanks = []
    for arrival in arrivals:
        passes = [grinds.lognormvariate(*GRIND)]
        while fails.random() < FAIL_SHARE:
            passes.append(grinds.lognormvariate(*GRIND))
        blanks.append((arrival, setups.lognormvariate(*SETUP), turns.lognormvariate(*TURN), passes))
    total = sum(len(blank[3]) for blank in blanks)
    return blanks, [dressings.lognormvariate(*DRESS) for _ in range(total // DRESS_EVERY)]


def simulated(name, seed, stop, busy=False):
    setters, rack, gap = SHOPS[name]
    blanks, dressings = draw(*((NEVER, int(1.25 * stop / 9)) if busy else (gap, 0)), stop, seed)
    done, spans = simulate(LATHES, setters, rack, DRESS_EVERY, stop, blanks, dressings)
    return [(time, time - blanks[n][0]) for time, n in done], spans


def table(runs):
    rows = [re.findall(r'(-?[\d.]+) \+/- ([\d.]+)', line) for line in sys.stdin if '+/-' in line]
    if [len(row) for row in rows] != [4, 3, 3, 3, 2, 4, 4]:
        sys.exit(f'expected 7 rows of 4, 3, 3, 3, 2, 4 and 4 estimates, not {rows}')
    own = [[] for _ in rows]
    own[0] = [[len([1 for time, _ in simulated(name, seed, END, busy=True)[0] if time >= WARM_UP]) / (END - WARM_UP) * SHIFT
               for seed in range(runs)] for name in SHOPS]
    for name in list(SHOPS)[:3]:
        found = [simulated(name, seed, END) for seed in range(runs)]
        own[1].append([statistics.mean(wait for time, wait in done if time >= WARM_UP) for done, _ in found])
        for row, key in ((2, 'blocked'), (3, 'unset')):
            own[row].append([100 * minutes(spans[key], WARM_UP, END) / (END - WARM_UP) / LATHES for _, spans in found])
    own[4] = [[a - b for a, b in zip(own[1][0], own[1][k])] for k in (1, 2)]
    found = [simulated('a fifth more', seed, START) for seed in range(runs)]
    for week in WEEKS:
        end = week * WEEK
        own[5].append([statistics.mean(wait for time, wait in done if end - WEEK <= time < end) for done, _ in found])
        own[6].append([sum(a < end <= b for a, b in spans['waiting']) for _, spans in found])
    names = ['most per shift', 'arrival to done', 'blocked (%)', 'no setter (%)', 'minutes saved', 'to done by week', 'pile by week']
    wrong = 0
    for name, row, columns in zip(names, rows, own):
        for (mean, half_width), values in zip(row, columns):
            here, error = statistics.mean(values), statistics.stdev(values) / math.sqrt(runs)
            # What simpulse prints is rounded, by at most half of its last digit.
            rounding = 0.5 * 10 ** -len(mean.partition('.')[2])
            allowed = 4 * math.hypot(error, float(half_width) / 1.98) + rounding
            good = abs(here - float(mean)) <= allowed
            wrong += not good
            print(f'{name:16} simpulse {float(mean):8.3f}  here {here:8.3f}  allowed {allowed:7.3f}  {"ok" if good else "DIFFERS"}')
    if wrong:
        sys.exit(f'{wrong} numbers differ')
    print('the independent program gives the same answer')


if __name__ == '__main__':
    if sys.argv[1:2] == ['replay']:
        replay()
    elif sys.argv[1:2] == ['table']:
        table(int(sys.argv[2]) if len(sys.argv) > 2 else 20)
    else:
        sys.exit(__doc__)
