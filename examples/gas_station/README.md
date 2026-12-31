# Gas Station Refueling

The example "Gas Station Refueling" of the SimPy 4.1.2 documentation (<https://simpy.readthedocs.io/en/4.1.2/examples/gas_station_refuel.html>), ported to simpulse. Cars take fuel from a common tank, and a control process calls a truck when the tank runs low. It shows `Container`.

- `original.py`: the SimPy example as published, changed only so that its random draws are recorded and its seed and size can be given.
- `tape.txt`: the draws it makes with the published seed, 42. `expected.txt`: what it prints then, which is also what the documentation shows.
- `station.blood`, `main.blood`: the port. It takes the draws from the tape in the order in which SimPy made them.
- `station_tests.blood`: the port prints `expected.txt`, line for line.
- `compare.sh`: the same comparison for 200 further seeds, each at two sizes (1000 and 50000 seconds).

From the repository root:

```
blood run gas_station.main
blood test gas_station
examples/gas_station/compare.sh
```

SimPy and its examples are copyright (c) 2013 Ontje Lünsdorf and Stefan Scherfke and are used under the MIT License, whose text is in [../porting/LICENSE-simpy.txt](../porting/LICENSE-simpy.txt). `original.py` and the port are derived from their work.
