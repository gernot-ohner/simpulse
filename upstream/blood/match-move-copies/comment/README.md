# What can be sent upstream: a short comment on an existing issue

Checked on 30 December 2026 against `anomalyco/blood` at `dev` a85b7e3a.

- The defect is known. Issues #2424 (open since 23 December) and #11322 describe it, and the
  maintainers' open pull request #12050 fixes it: built here on top of `dev`, every shape in
  the table below dropped to 0 copies.
- The project accepts no outside pull requests and ignores patches pasted into issues
  (`CONTRIBUTING.md`: "We are not accepting outside pull requests"; "No patches, diffs, or
  implementation prescriptions"). No fix was written here for that reason.
- What its rules allow is a short comment on an existing issue "only when you have a distinct
  reproduction or new version/platform data". Ours is distinct in one respect: the enum itself
  is `linear` and the copied field sits in a variant with no linear field.

## The comment, ready to paste on #2424 (nothing has been posted)

> Still present in `blood 0.0.28 (#43475fb3)` and on `dev` at a85b7e3a, macOS arm64, Apple
> clang 21. Here the enum itself is `linear` and the copied field sits in a variant with no
> linear field. The test fails with `100 != 0`; binding `{ count, list }` instead gives 0. If
> the first field is a `str`, it is copied too, but shows up in `heap_allocs()`, not
> `buffer_copies()`.

followed by the program in `main.blood.txt` (with `package.blood.txt` as its package file;
the `.txt` keeps them out of this workspace's build). Leave out any cause or fix.

## Copies in 100 steps (release build, macOS arm64)

| Pattern | 0.0.28 | `dev` a85b7e3a | `dev` + PR #12050 |
|---|---|---|---|
| linear `{list, count}` | 100 | 100 | 0 |
| linear `{count, list}` | 0 | 0 | 0 |
| linear `{a, b}` | 100 | 100 | 0 |
| linear `{a, b, c}` | 200 | 200 | 0 |
| linear, nested linear enum first | 100 | 100 | 0 |
| linear `{str, vec}`, heap allocations | 100 | 100 | 0 |
| ordinary enum, same shapes | 0 | 0 | 0 |

## Corrections to the draft report in the folder above

- A `str` is copied too, and `@budget(max_buffer_copies: 0)` does not catch it; a
  heap-allocation budget does.
- "Ordinary enum: no copy" holds only when no variant contains a linear value (#2424 and
  #11322 show ordinary enums that do copy).
- The draft names this project and is superseded by the comment above; do not send it.

For this library: keep the workarounds until a Blood release contains #12050 or its equal.
