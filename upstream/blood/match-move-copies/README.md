# Draft report for Blood: `match move` on a linear enum copies every owned field except the one bound last

**Status: draft, not sent.** Written 30 December 2026 for Blood 0.0.28 (macOS 15, arm64). Where Blood takes reports was not checked.

## Summary

Taking a `linear enum` apart with `match move` and rebuilding it copies each owned payload (a `Vec`, for example) unless that payload is the last binding in the arm's pattern. The order of the fields in the declaration and in the rebuilt value does not matter; only the order of the bindings in the pattern does. Swapping two names in a pattern turns an O(1) step into an O(n) one.

The same code on an ordinary enum, on a pattern with two lists, and on a struct taken apart with `let` makes no copy.

## Smallest case

```
pub linear struct Token {}

pub linear enum Lin {
    Waiting { list: Vec<f64>, count: u64 },
    Holding { token: Token },
}

// copies `list` on every call
pub fn lin_list_first(move s: Lin) -> Lin {
    match move s {
        .Waiting { list, count } => Lin.Waiting { list, count: count + 1 },
        .Holding { token } => Lin.Holding { token }
    }
}

// moves `list`
pub fn lin_list_last(move s: Lin) -> Lin {
    match move s {
        .Waiting { count, list } => Lin.Waiting { list, count: count + 1 },
        .Holding { token } => Lin.Holding { token }
    }
}
```

## Measured

`std.perf.buffer_copies()` around 100 calls, list of 1,000 doubles (`copies_tests.blood` in this folder, `blood test`):

| Type | Pattern | Buffer copies in 100 steps |
| --- | --- | --- |
| linear enum | `{ list, count }` | 100 |
| linear enum | `{ count, list }` | 0 |
| ordinary enum | `{ list, count }` | 0 |
| ordinary enum | `{ count, list }` | 0 |
| ordinary enum, two lists | `{ a, b }` | 0 |
| struct, `let Rec { list, count } = move r` | | 0 |

## Expected

`match move` consumes the scrutinee, so every owned binding can be moved out. No copy in any row.

## Why it matters

A state machine that owns its data takes its state apart and rebuilds it on every step. In simpulse a process that carried two lists of a million doubles made a run of one million customers take 432 s; with the lists moved out of the state it takes 0.2 s. Nothing in the source showed the difference, and no diagnostic or lint fired. `blood profile --sample` attributed 92% of the time to `buf_copy`, which is how it was found.

## Relation to what is documented

- The skill's trap list says `match move` on an *implicitly recursive* enum "deep-clones every extracted owning field". The enum above is not recursive, and here the copy depends on the order of the bindings, which that entry does not mention.
- The same list says plain `match` copies enum payloads. This report is about `match move`.

So this may be the documented behaviour reaching further than documented, or a separate defect. Either way the dependence on binding order looks unintended.

## Workarounds in use

- Bind the one heavy field last. This covers only one field for each pattern.
- Keep heavy data out of linear enums (simpulse keeps it in the simulation state and refers to it by index).
- Guard hot paths with `@budget(max_buffer_copies: 0)` so that a copy traps in a test.

## Not checked

- Other toolchain versions, Linux, the VM engine (`--engine vm`), release builds (the counts above are from the default native test build).
- Whether a `Box` payload, a `str`, or a nested linear struct behaves the same.
- Whether a linear *struct* containing a list and a linear field is affected.

## To reproduce

```
cd upstream/blood/match-move-copies
blood test
```

The last test asserts the copy count of 100. It passes on 0.0.28 and will fail once the compiler moves the field.
