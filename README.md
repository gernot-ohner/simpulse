# des

A discrete-event simulation library for the Blood language, aiming at feature parity with the core of SimPy 4.1. Its distinguishing property is meant to be evidence of correctness: every kernel and resource behaviour is checked against an independent oracle, and the checks ship with the library.

`des` is a working package name.

## Status

Specification only. No code exists yet, and nothing in the spec has been compiled. Blood is pre-alpha (0.0.27 when the spec was written), so every Blood identifier in the spec that is not quoted from Blood's own material is a proposal.

The next step is milestone M0, a feasibility spike that has to answer the open questions in [section 6 of the spec](docs/spec.md#6-open-questions) before anything else is built.

## Contents

- [docs/spec.md](docs/spec.md): the specification, draft 0.1 (30 December 2026). It covers purpose and scope, the oracles used as ground truth, the design, the verification plan, milestones, open questions and risks.

## Milestones

| Milestone | Content |
| --- | --- |
| M0 | Feasibility spike on the open questions |
| M1 | Event-scheduling core, naive reference kernel, trace |
| M2 | Process layer and `Resource` |
| M3 | Remaining resource types, interrupts, condition events, SimPy harness |
| M4 | Generator, variates, statistics |
| M5 | Experiment runner, model checking of protocols, examples, WebAssembly build |

Exit criteria for each are in [section 5 of the spec](docs/spec.md#5-milestones).
