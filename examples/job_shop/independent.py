"""The shop of README.md without simpulse, SimPy or an event list, to check what job_shop.main prints.

    blood run job_shop.main | python3 -I examples/job_shop/independent.py [YEARS]

It works through the jobs one after another: the mill that is free first takes the best job that has
come by then. The random numbers are Python's, so the two agree up to chance: every number of the
table has to lie within 4 standard errors of the one computed here. Both sides have fixed seeds, so
the result is the same every time. Needs only the standard library.
"""
import heapq
import math
import random
import re
import statistics
import sys

GAP, WORK, DEVIATION, RUSH_SHARE, UPTIME, REPAIR = 50 / 60, 2.0, 1.5, 0.2, 40.0, 2.0
WARM_UP, END = 500.0, 500.0 + 8760.0
LONG_WAIT = 8.0


def one_year(mills, seed):
    """The mean wait of normal and of rush jobs, in minutes, and the percentage of long waits."""
    # A generator for each source of randomness, so that the years are the same for any number of mills.
    draw = random.Random(f'{seed} jobs')
    breakdowns = [random.Random(f'{seed} mill {i}') for i in range(mills)]
    log_variance = math.log(1 + (DEVIATION / WORK) ** 2)
    log_mean = math.log(WORK) - log_variance / 2
    jobs, time = [], 0.0
    while (time := time + draw.expovariate(1 / GAP)) < END:
        jobs.append((time, draw.lognormvariate(log_mean, math.sqrt(log_variance)), draw.random() < RUSH_SHARE))
    hours_left = [r.expovariate(1 / UPTIME) for r in breakdowns]
    free = [(0.0, i) for i in range(mills)]
    queue, come, waits = [], 0, {True: [], False: []}
    while come < len(jobs) or queue:
        now, mill = heapq.heappop(free)
        if not queue:
            now = max(now, jobs[come][0])
        while come < len(jobs) and jobs[come][0] <= now:
            arrival, work, rush = jobs[come]
            heapq.heappush(queue, (not rush, arrival, work))
            come += 1
        if now >= END:
            break
        normal, arrival, work = heapq.heappop(queue)
        if now >= WARM_UP:
            waits[not normal].append(now - arrival)
        # The mill works on the job, with a repair each time its running hours are up.
        while work > hours_left[mill]:
            work -= hours_left[mill]
            now += hours_left[mill] + breakdowns[mill].expovariate(1 / REPAIR)
            hours_left[mill] = breakdowns[mill].expovariate(1 / UPTIME)
        hours_left[mill] -= work
        heapq.heappush(free, (now + work, mill))
    long = sum(wait > LONG_WAIT for wait in waits[False]) / len(waits[False])
    return 60 * statistics.mean(waits[False]), 60 * statistics.mean(waits[True]), 100 * long


def main():
    years = int(sys.argv[1]) if len(sys.argv) > 1 else 100
    three = [one_year(3, seed) for seed in range(years)]
    four = [one_year(4, seed) for seed in range(years)]
    text = sys.stdin.read()
    table = [re.findall(r'([\d.]+) \+/- ([\d.]+)', line) for line in text.splitlines() if '+/-' in line]
    if [len(row) for row in table] != [3, 3, 3]:
        sys.exit(f'expected a table of 3 rows and 3 columns, not:\n{text}')
    wrong = 0
    for k, name in enumerate(['wait of a normal job', 'wait of a rush job', 'long waits']):
        columns = [[y[k] for y in three], [y[k] for y in four], [a[k] - b[k] for a, b in zip(three, four)]]
        for title, values, (mean, half_width) in zip(['3 mills', '4 mills', 'saved'], columns, table[k]):
            own, error = statistics.mean(values), statistics.stdev(values) / math.sqrt(years)
            # What simpulse prints is rounded, by at most half of its last digit.
            rounding = 0.5 * 10 ** -len(mean.split('.')[1])
            allowed = 4 * math.hypot(error, float(half_width) / 1.98) + rounding
            good = abs(own - float(mean)) <= allowed
            wrong += not good
            print(f'{name:22}{title:9}simpulse {float(mean):7.2f}  here {own:7.2f}  allowed {allowed:5.2f}  {"ok" if good else "DIFFERS"}')
    if wrong:
        sys.exit(f'{wrong} of 9 numbers differ')
    print('the independent program gives the same answer')


if __name__ == '__main__':
    main()
