# Process Communication

The example "Process Communication" of the SimPy 4.1.2 documentation (<https://simpy.readthedocs.io/en/4.1.2/examples/process_communication.html>), ported to simpulse. A generator sends messages through a store to one consumer, and then through a store for each of two consumers. It shows `Store`, and puts that nobody waits for.

- `original.py`: the SimPy example as published, changed only so that its random draws are recorded and its seed and size can be given.
- `tape.txt`: the draws it makes with the published seed, 42. `expected.txt`: what it prints then, which is also what the documentation shows.
- `pipes.blood`, `main.blood`: the port. It takes the draws from the tape in the order in which SimPy made them.
- `pipes_tests.blood`: the port prints `expected.txt`, line for line.
- `compare.sh`: the same comparison for 200 further seeds, each at two sizes (horizons of 100 and 2000).

From the repository root:

```
blood run process_communication.main
blood test process_communication
examples/process_communication/compare.sh
```

SimPy and its examples are copyright (c) 2013 Ontje Lünsdorf and Stefan Scherfke and are used under the MIT License, whose text is in [../porting/LICENSE-simpy.txt](../porting/LICENSE-simpy.txt). `original.py` and the port are derived from their work.
