# Job Shop

A machine shop with rush jobs and breakdowns, and an experiment that says what one more mill is worth. It is the example to copy if your machines are not all alike, or if each has a history, such as the running hours since its last repair.

## The question

"We run three mills around the clock. A job comes in every 50 minutes on average and needs two hours on a mill, give or take an hour and a half. One job in five is a rush job: it goes before everything else that waits, but we do not take a job off a mill for it. A mill breaks down after 40 running hours on average, and the repair takes two hours. Then we finish the job that was on it. What would a fourth mill buy us?"

`blood run job_shop.main` answers:

<!-- output of: job_shop.main -->
```
What does a fourth mill buy? Means over 100 simulated years, with 95% intervals.

                                         3 mills             4 mills               saved
wait of a normal job           186.5 +/- 5.8 min    26.1 +/- 0.6 min   160.4 +/- 5.4 min
wait of a rush job              29.9 +/- 0.3 min     9.9 +/- 0.2 min    20.0 +/- 0.2 min
normal jobs that wait > 8 h     11.73 +/- 0.61 %     0.13 +/- 0.03 %    11.59 +/- 0.60 %
```

A normal job waits three hours today and under half an hour with the fourth mill. Today about one normal job in nine waits longer than a shift; with the fourth mill it is about one in 800.

A wait lasts from the arrival of a job until a mill starts on it. What the customer did not say, the model assumes: the times between jobs, the running hours and the repairs are exponential, and the work is lognormal with a mean of 2 hours and a standard deviation of 1.5.

## How the model works

- **`shop.blood`** is the model. Every mill is a process that owns its random streams and the running hours it has left. It takes jobs from a priority store, breaks down when its hours are up, and after the repair finishes the work that was left. It knows itself when it will break down, so nobody has to interrupt it.
- The jobs of a run are drawn before it starts and kept in three series, so that job 17 is the same job with three mills and with four.
- The key of a job in the queue is its number, minus 10^12 for a rush job. A priority store does not keep equal keys in the order of arrival, so no two jobs have the same key.
- **`main.blood`** is the experiment: both shops run through the same 100 years, and the savings are compared year by year. It also shows how to print what went wrong if a replication fails.

To ask about your own shop, change `customers_shop` in `main.blood`. A machine without breakdowns has the uptime `simpulse.Dist.constant(1.0e12)?`.

## How it is checked

- **`theory_tests.blood`** compares the model with formulas that use nothing of simpulse: Erlang C (one kind of job, no breakdowns, three and four mills, also for the share of long waits), Cobham's formula (rush jobs), and Pollaczek and Khinchine's (one mill with breakdowns). Six jobs with breakdowns are worked out by hand.
- **`second_model_tests.blood`** has the shop the other way round, with jobs as processes and the mills as a `PriorityResource`. Without breakdowns the two give the same waits, to 10^-9 hours.
- **`check.sh`** compares the table above with `independent.py`, which computes the same shop in plain Python without an event list and with other random numbers. CI runs it.

From the repository root:

```
blood run job_shop.main
blood test job_shop
examples/job_shop/check.sh
```
