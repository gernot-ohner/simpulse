# Kept from the review of the M3 kernel

Scratch programs of the reviewer, copied here unchanged so they outlive the session's
scratch folder. They are not members of the workspace and are not run by CI.

- `fuzz/`: a second random-model generator (conditions four deep, reused tickets, pauses,
  capacities 1 to 3; no stores or priorities), with its SimPy counterpart `fuzz.py`.
- `memory/`: the loops behind the memory table in `docs/reviews/m3-kernel.md`, and the
  misuse cases.

They were written against m3-parity f66a18c and may need their paths adjusted to build.
