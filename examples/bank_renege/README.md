# Bank Renege

The example "Bank Renege" of the SimPy 4.1.2 documentation (<https://simpy.readthedocs.io/en/4.1.2/examples/bank_renege.html>), ported to simpulse. Customers wait for a counter and leave when their patience ends. It shows `request | timeout`.

- `original.py`: the SimPy example as published, changed only so that its random draws are recorded and its seed and size can be given.
- `tape.txt`: the draws it makes with the published seed, 42. `expected.txt`: what it prints then, which is also what the documentation shows.
- `bank.blood`, `main.blood`: the port. It takes the draws from the tape in the order in which SimPy made them.
- `bank_tests.blood`: the port prints `expected.txt`, line for line.
- `compare.sh`: the same comparison for 200 further seeds, each at two sizes (5 and 200 customers).

From the repository root:

```
blood run bank_renege.main
blood test bank_renege
examples/bank_renege/compare.sh
```

SimPy and its examples are copyright (c) 2013 Ontje Lünsdorf and Stefan Scherfke and are used under the MIT License, whose text is in [../porting/LICENSE-simpy.txt](../porting/LICENSE-simpy.txt). `original.py` and the port are derived from their work.
