# The example "Movie Renege" of the SimPy 4.1.2 documentation,
# https://simpy.readthedocs.io/en/4.1.2/examples/movie_renege.html
# Copyright (c) 2013 Ontje Lünsdorf and Stefan Scherfke, MIT License; see
# examples/porting/LICENSE-simpy.txt.
#
# Changed for simpulse in two ways only: every random draw goes through `draw`, which records
# it, and the seed, the tape file and SIM_TIME can be given on the command line:
#   original.py [SEED [TAPE [SIM_TIME]]]        TAPE "-": do not record
"""
Movie renege example

Covers:

- Resources: Resource
- Condition events
- Shared events

Scenario:
  A movie theatre has one ticket counter selling tickets for three
  movies (next show only). When a movie is sold out, all people waiting
  to buy tickets for that movie renege (leave queue).

"""

from __future__ import annotations

import random
import sys
from typing import Dict, List, NamedTuple, Optional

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

    def randint(self, low, high):
        x = random.randint(low, high)
        self.note(x)
        return x

    def choice(self, values):
        x = random.choice(values)
        self.note(values.index(x))
        return x


draw = Recorder(sys.argv[2] if len(sys.argv) > 2 else '-')

RANDOM_SEED = int(sys.argv[1]) if len(sys.argv) > 1 else 42
TICKETS = 50  # Number of tickets per movie
SELLOUT_THRESHOLD = 2  # Fewer tickets than this is a sellout
SIM_TIME = int(sys.argv[3]) if len(sys.argv) > 3 else 120  # Simulate until


def moviegoer(env, movie, num_tickets, theater):
    """A moviegoer tries to by a number of tickets (*num_tickets*) for
    a certain *movie* in a *theater*.

    If the movie becomes sold out, she leaves the theater. If she gets
    to the counter, she tries to buy a number of tickets. If not enough
    tickets are left, she argues with the teller and leaves.

    If at most one ticket is left after the moviegoer bought her
    tickets, the *sold out* event for this movie is triggered causing
    all remaining moviegoers to leave.

    """
    with theater.counter.request() as my_turn:
        # Wait until it's our turn or until the movie is sold out
        result = yield my_turn | theater.sold_out[movie]

        # Check if it's our turn or if movie is sold out
        if my_turn not in result:
            theater.num_renegers[movie] += 1
            return

        # Check if enough tickets left.
        if theater.available[movie] < num_tickets:
            # Moviegoer leaves after some discussion
            yield env.timeout(0.5)
            return

        # Buy tickets
        theater.available[movie] -= num_tickets
        if theater.available[movie] < SELLOUT_THRESHOLD:
            # Trigger the "sold out" event for the movie
            theater.sold_out[movie].succeed()
            theater.when_sold_out[movie] = env.now
            theater.available[movie] = 0
        yield env.timeout(1)


def customer_arrivals(env, theater):
    """Create new *moviegoers* until the sim time reaches 120."""
    while True:
        yield env.timeout(draw.expovariate(1 / 0.5))

        movie = draw.choice(theater.movies)
        num_tickets = draw.randint(1, 6)
        if theater.available[movie]:
            env.process(moviegoer(env, movie, num_tickets, theater))


class Theater(NamedTuple):
    counter: simpy.Resource
    movies: List[str]
    available: Dict[str, int]
    sold_out: Dict[str, simpy.Event]
    when_sold_out: Dict[str, Optional[float]]
    num_renegers: Dict[str, int]


# Setup and start the simulation
print('Movie renege')
random.seed(RANDOM_SEED)
env = simpy.Environment()

# Create movie theater
movies = ['Python Unchained', 'Kill Process', 'Pulp Implementation']
theater = Theater(
    counter=simpy.Resource(env, capacity=1),
    movies=movies,
    available=dict.fromkeys(movies, TICKETS),
    sold_out={movie: env.event() for movie in movies},
    when_sold_out=dict.fromkeys(movies),
    num_renegers=dict.fromkeys(movies, 0),
)

# Start process and run
env.process(customer_arrivals(env, theater))
env.run(until=SIM_TIME)

# Analysis/results
for movie in movies:
    if theater.sold_out[movie]:
        sellout_time = theater.when_sold_out[movie]
        num_renegers = theater.num_renegers[movie]
        print(
            f'Movie "{movie}" sold out {sellout_time:.1f} minutes '
            f'after ticket counter opening.'
        )
        print(f'  Number of people leaving queue when film sold out: {num_renegers}')
