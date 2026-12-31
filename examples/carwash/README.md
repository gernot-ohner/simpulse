# Carwash

The example "Carwash" of the SimPy 4.1.2 documentation (<https://simpy.readthedocs.io/en/4.1.2/examples/carwash.html>), ported to simpulse. Cars wait for one of two machines and then for a washing process that they start. It shows a process that waits for the end of another.

- `original.py`: the SimPy example as published, changed only so that its random draws are recorded and its seed and size can be given.
- `tape.txt`: the draws it makes with the published seed, 42. `expected.txt`: what it prints then, which is also what the documentation shows.
- `carwash.blood`, `main.blood`: the port. It takes the draws from the tape in the order in which SimPy made them.
- `carwash_tests.blood`: the port prints `expected.txt`, line for line.
- `compare.sh`: the same comparison for 200 further seeds, each at two sizes (20 and 1000 minutes).

From the repository root:

```
blood run carwash.main
blood test carwash
examples/carwash/compare.sh
```

SimPy and its examples are copyright (c) 2013 Ontje Lünsdorf and Stefan Scherfke and are used under the MIT License, whose text is in [../porting/LICENSE-simpy.txt](../porting/LICENSE-simpy.txt). `original.py` and the port are derived from their work.
