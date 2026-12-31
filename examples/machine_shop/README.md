# Machine Shop

The example "Machine Shop" of the SimPy 4.1.2 documentation (<https://simpy.readthedocs.io/en/4.1.2/examples/machine_shop.html>), ported to simpulse. Ten machines break down, and one repairman leaves less important jobs to mend them. It shows interrupts and `PreemptiveResource`. The original prints only the number of parts of each machine, so the comparison sees less of the run than in most other examples; the port also fails if it does not use exactly the draws that SimPy made.

- `original.py`: the SimPy example as published, changed only so that its random draws are recorded and its seed and size can be given.
- `tape.txt`: the draws it makes with the published seed, 42. `expected.txt`: what it prints then, which is also what the documentation shows.
- `shop.blood`, `main.blood`: the port. It takes the draws from the tape in the order in which SimPy made them.
- `shop_tests.blood`: the port prints `expected.txt`, line for line.
- `compare.sh`: the same comparison for 200 further seeds, each at two sizes (4 and 12 weeks).

From the repository root:

```
blood run machine_shop.main
blood test machine_shop
examples/machine_shop/compare.sh
```

SimPy and its examples are copyright (c) 2013 Ontje Lünsdorf and Stefan Scherfke and are used under the MIT License, whose text is in [../porting/LICENSE-simpy.txt](../porting/LICENSE-simpy.txt). `original.py` and the port are derived from their work.
