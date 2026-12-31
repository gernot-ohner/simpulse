# Event Latency

The example "Event Latency" of the SimPy 4.1.2 documentation (<https://simpy.readthedocs.io/en/4.1.2/examples/latency.html>), ported to simpulse. A sender puts messages on a cable that delays each of them, and a receiver takes them from a store. It shows `Store` and a process for each message on its way.

- `original.py`: the SimPy example as published, changed only so that its duration can be given. It makes no random draws, so there is no tape.
- `expected.txt`: what it prints, which is also what the documentation shows.
- `cable.blood`, `main.blood`: the port.
- `cable_tests.blood`: the port prints `expected.txt`, line for line.
- `compare.sh`: the same comparison for the durations 1 to 200 and for ten times each of them.

From the repository root:

```
blood run event_latency.main
blood test event_latency
examples/event_latency/compare.sh
```

SimPy and its examples are copyright (c) 2013 Ontje Lünsdorf and Stefan Scherfke and are used under the MIT License, whose text is in [../porting/LICENSE-simpy.txt](../porting/LICENSE-simpy.txt). `original.py` and the port are derived from their work.
