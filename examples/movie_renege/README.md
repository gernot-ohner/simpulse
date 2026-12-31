# Movie Renege

The example "Movie Renege" of the SimPy 4.1.2 documentation (<https://simpy.readthedocs.io/en/4.1.2/examples/movie_renege.html>), ported to simpulse. One counter sells tickets for three movies; when a movie is sold out, all who wait for it leave. It shows a signal that many processes share. The original prints only a summary, so the comparison sees less of the run than in the other examples; the port also fails if it does not use exactly the draws that SimPy made.

- `original.py`: the SimPy example as published, changed only so that its random draws are recorded and its seed and size can be given.
- `tape.txt`: the draws it makes with the published seed, 42. `expected.txt`: what it prints then, which is also what the documentation shows.
- `theater.blood`, `main.blood`: the port. It takes the draws from the tape in the order in which SimPy made them.
- `theater_tests.blood`: the port prints `expected.txt`, line for line.
- `compare.sh`: the same comparison for 200 further seeds, each at two sizes (120 and 240 minutes).

From the repository root:

```
blood run movie_renege.main
blood test movie_renege
examples/movie_renege/compare.sh
```

SimPy and its examples are copyright (c) 2013 Ontje Lünsdorf and Stefan Scherfke and are used under the MIT License, whose text is in [../porting/LICENSE-simpy.txt](../porting/LICENSE-simpy.txt). `original.py` and the port are derived from their work.
