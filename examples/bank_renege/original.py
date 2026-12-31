# The example "Bank Renege" of the SimPy 4.1.2 documentation,
# https://simpy.readthedocs.io/en/4.1.2/examples/bank_renege.html
# Copyright (c) 2013 Ontje Lünsdorf and Stefan Scherfke, MIT License; see
# examples/porting/LICENSE-simpy.txt.
#
# Changed for simpulse in two ways only: every random draw goes through `draw`, which records
# it, and the seed, the tape file and NEW_CUSTOMERS can be given on the command line:
#   original.py [SEED [TAPE [NEW_CUSTOMERS]]]        TAPE "-": do not record
"""
Bank renege example

Covers:

- Resources: Resource
- Condition events

Scenario:
  A counter with a random service time and customers who renege. Based on the
  program bank08.py from TheBank tutorial of SimPy 2. (KGM)

"""

import random
import sys

import simpy


class Recorder:
    """Passes draws on from `random` and writes each to the tape."""

    def __init__(self, path):
        self.tape = None if path == '-' else open(path, 'w')

    def note(self, x):
        if self.tape:
            print(repr(float(x)), file=self.tape)

    def expovariate(self, rate):
        x = random.expovariate(rate)
        self.note(x)
        return x

    def uniform(self, low, high):
        x = random.uniform(low, high)
        self.note(x)
        return x


draw = Recorder(sys.argv[2] if len(sys.argv) > 2 else '-')

RANDOM_SEED = int(sys.argv[1]) if len(sys.argv) > 1 else 42
NEW_CUSTOMERS = int(sys.argv[3]) if len(sys.argv) > 3 else 5  # Total number of customers
INTERVAL_CUSTOMERS = 10.0  # Generate new customers roughly every x seconds
MIN_PATIENCE = 1  # Min. customer patience
MAX_PATIENCE = 3  # Max. customer patience


def source(env, number, interval, counter):
    """Source generates customers randomly"""
    for i in range(number):
        c = customer(env, f'Customer{i:02d}', counter, time_in_bank=12.0)
        env.process(c)
        t = draw.expovariate(1.0 / interval)
        yield env.timeout(t)


def customer(env, name, counter, time_in_bank):
    """Customer arrives, is served and leaves."""
    arrive = env.now
    print(f'{arrive:7.4f} {name}: Here I am')

    with counter.request() as req:
        patience = draw.uniform(MIN_PATIENCE, MAX_PATIENCE)
        # Wait for the counter or abort at the end of our tether
        results = yield req | env.timeout(patience)

        wait = env.now - arrive

        if req in results:
            # We got to the counter
            print(f'{env.now:7.4f} {name}: Waited {wait:6.3f}')

            tib = draw.expovariate(1.0 / time_in_bank)
            yield env.timeout(tib)
            print(f'{env.now:7.4f} {name}: Finished')

        else:
            # We reneged
            print(f'{env.now:7.4f} {name}: RENEGED after {wait:6.3f}')


# Setup and start the simulation
print('Bank renege')
random.seed(RANDOM_SEED)
env = simpy.Environment()

# Start processes and run
counter = simpy.Resource(env, capacity=1)
env.process(source(env, NEW_CUSTOMERS, INTERVAL_CUSTOMERS, counter))
env.run()
