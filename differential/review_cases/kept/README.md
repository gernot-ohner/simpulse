# Kept from the review of the M3 kernel

Scratch programs of the reviewer, copied here unchanged so they outlive the session's
scratch folder. They are not members of the workspace and are not run by CI.

- `memory/`: the loops behind the memory table in `docs/reviews/m3-kernel.md`, and the
  misuse cases.

They were written against m3-parity 081eecc and may need their paths adjusted to build.

The second random-model generator of that review, `fuzz/`, was here too. It is part of the
comparison with SimPy now: `differential/trees/`, `trees.py` and `trees.sh`.
