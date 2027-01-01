"""The test vectors of rng_tests.blood: MRG32k3a in exact integers, from the literature.

The generator is written from the recurrences in P. L'Ecuyer, "Good parameters and
implementations for combined multiple recursive random number generators", Operations Research
47(1), 1999, and the spacing of streams and substreams from P. L'Ecuyer, R. Simard, E. J. Chen
and W. D. Kelton, "An object-oriented random-number package with many long streams and
substreams", Operations Research 50(6), 2002:

    x[n] = (1403580 x[n-2] - 810728 x[n-3])  mod 4294967087
    y[n] = (527612 y[n-1] - 1370589 y[n-3])  mod 4294944443
    z[n] = (x[n] - y[n]) mod 4294967087
    u[n] = z[n] / 4294967088, or 4294967087 / 4294967088 if z[n] is 0

It jumps ahead without a matrix: x^N modulo the characteristic polynomial of a recurrence has
the coefficients that give the term N steps on from three terms in a row. rng.blood multiplies
by the powers of the transition matrices instead, so that the two share only the recurrences.

Each vector is a random program: a seed, a stream, and up to 24 steps that draw numbers, move
between substreams and switch the antithetic numbers on or off. Its checksum covers the bits
of every number drawn and the state at the end.

Usage: python -I mrg32k3a_vectors.py           prints the two functions with the literals, to be
                                               pasted between the markers in rng_tests.blood
       python -I mrg32k3a_vectors.py --check   checks this file against the published states and
                                               numbers and rng.blood's matrices against this
                                               file, computes the checksums again and compares
                                               them with rng_tests.blood; exits 1 if any differs
"""
import pathlib
import re
import struct
import sys

M1, M2 = 4294967087, 4294944443
# x[n] = P1[0] x[n-3] + P1[1] x[n-2] + P1[2] x[n-1], and the same for y.
P1 = (-810728, 1403580, 0)
P2 = (-1370589, 0, 527612)
STREAM, SUBSTREAM = 1 << 127, 1 << 76
# RngStreams multiplies by this double and does not divide; the last bit can differ.
NORM = 1.0 / 4294967088.0

MASK = (1 << 64) - 1
FAST, BLOCKS, BLOCK = 128, 20, 100

ROOT = pathlib.Path(__file__).resolve().parent.parent
TESTS = ROOT / "src" / "rng_tests.blood"
LIBRARY = ROOT / "src" / "rng.blood"


def times(a, b, p, m):
    """The product of two polynomials of degree 2 modulo x^3 - p[2] x^2 - p[1] x - p[0]."""
    c = [0] * 5
    for i in range(3):
        for j in range(3):
            c[i + j] += a[i] * b[j]
    for top in (4, 3):
        for i in range(3):
            c[top - 3 + i] += c[top] * p[i]
    return [v % m for v in c[:3]]


def jump(state, n, p, m):
    """The three terms that come n steps after the three terms `state`."""
    power, base = [1, 0, 0], [0, 1, 0]
    while n:
        if n & 1:
            power = times(power, base, p, m)
        base = times(base, base, p, m)
        n >>= 1
    terms = list(state)
    for _ in range(2):
        terms.append(sum(c * t for c, t in zip(p, terms[-3:])) % m)
    return [sum(power[i] * terms[k + i] for i in range(3)) % m for k in range(3)]


def after(seed, n):
    return jump(seed[:3], n, P1, M1) + jump(seed[3:], n, P2, M2)


class Stream:
    def __init__(self, seed, index=0):
        self.start = after(seed, index * STREAM)
        self.substream = 0
        self.antithetic = False
        self.move(0)

    def move(self, substream):
        self.substream = substream
        self.state = after(self.start, substream * SUBSTREAM)

    def next(self):
        s = self.state
        x = sum(c * t for c, t in zip(P1, s[:3])) % M1
        y = sum(c * t for c, t in zip(P2, s[3:])) % M2
        self.state = [s[1], s[2], x, s[4], s[5], y]
        u = ((x - y) % M1 or M1) * NORM
        return 1.0 - u if self.antithetic else u


class Gen:
    def __init__(self, seed):
        self.state = seed

    def bits(self):
        self.state = (self.state * 6364136223846793005 + 1442695040888963407) & MASK
        return self.state >> 33

    def pick(self, n):
        return self.bits() % n

    def wide(self):
        return self.bits() << 33 | self.bits()

    def term(self, m):
        k = self.pick(8)
        return (0, 1, m - 1)[k] if k < 3 else self.wide() % m

    def count(self):
        return self.wide() if self.pick(4) == 0 else self.pick(10)


def mix(h, x):
    y = ((h ^ x) * 6364136223846793005) & MASK
    return y ^ (y >> 32)


def checksum(number):
    g = Gen(number)
    seed = [g.term(M1) for _ in range(3)] + [g.term(M2) for _ in range(3)]
    for at in (0, 3):
        if seed[at:at + 3] == [0, 0, 0]:
            seed[at] = 1
    h = 0
    for word in after(seed, g.count()):
        h = mix(h, word)
    s = Stream(seed, g.count())
    for _ in range(1 + g.pick(24)):
        op = g.pick(8)
        if op == 0:
            s.move(0)
        elif op == 1:
            s.move(s.substream)
        elif op == 2:
            s.move(s.substream + 1)
        elif op == 3:
            s.move(g.count())
        elif op == 4:
            s.antithetic = not s.antithetic
        else:
            for _ in range(1 + g.pick(8)):
                h = mix(h, struct.unpack("<Q", struct.pack("<d", s.next()))[0])
    for word in s.state:
        h = mix(h, word)
    return h


def fast():
    return [checksum(number) for number in range(FAST)]


def slow():
    sums = []
    for block in range(BLOCKS):
        h = 0
        for i in range(BLOCK):
            h = mix(h, checksum(FAST + block * BLOCK + i))
        sums.append(h)
    return sums


def function(name, sums):
    lines = [f"priv fn {name}() -> Vec<u64> {{", "    ["]
    for at in range(0, len(sums), 5):
        lines.append("        " + ", ".join(f"0x{s:016x}" for s in sums[at:at + 5]) + ",")
    return "\n".join(lines + ["    ]", "}"])


def recorded(name):
    text = TESTS.read_text()
    body = re.search(rf"^priv fn {name}\(\) -> Vec<u64> \{{\n(.*?)^\}}", text, re.M | re.S)
    if body is None:
        sys.exit(f"FAIL: {TESTS} has no function {name}")
    return [int(s, 16) for s in re.findall(r"0x([0-9a-f]+)", body[1])]


# From test2RngStream.res of RngStreams (github.com/umontreal-simul/RngStreams, commit b47f576):
# a seed, a number of steps, and the state after them.
PUBLISHED_STATES = [
    ([12345] * 6, STREAM, [3692455944, 1366884236, 2968912127, 335948734, 4161675175, 475798818]),
    ([12345] * 6, 2 * STREAM, [1015873554, 1310354410, 2249465273, 994084013, 2912484720, 3876682925]),
    ([12345] * 6, 35, [1040577685, 3747037609, 277208355, 1712706441, 627445683, 2408037141]),
    ([12345] * 6, 34, [2633078466, 1040577685, 3747037609, 3152585150, 1712706441, 627445683]),
    ([1] * 6, STREAM, [2662865579, 741857976, 4206142246, 3352832365, 2519202871, 655500294]),
    ([1] * 6, 2 * STREAM, [3784663252, 802042081, 160569404, 3391851556, 2150317468, 54240022]),
    ([1] * 6, 3 * STREAM, [3276123839, 3170955788, 1470482105, 884064067, 1017894425, 16401881]),
]

# From the same file: a stream of the seed 12345, a substream, and its first numbers.
PUBLISHED_NUMBERS = [
    (2, 0, ["0.7285097861965", "0.9655872822837", "0.9961841304801", "0.1149884161813", "0.9731454191297"]),
    (2, 4, ["0.1734545396358", "0.03286351608942", "0.2643169129682", "0.3059403602117", "0.5476303035177"]),
]


def matrix(n, p, m):
    """The transition matrix for n steps: its columns are the images of the unit vectors."""
    columns = [jump([int(i == k) for i in range(3)], n, p, m) for k in range(3)]
    return [columns[c][r] for r in range(3) for c in range(3)]


def check():
    failures = 0
    for seed, steps, want in PUBLISHED_STATES:
        failures += after(seed, steps) != want
    for stream, substream, want in PUBLISHED_NUMBERS:
        s = Stream([12345] * 6, stream)
        s.move(substream)
        failures += [f"{s.next():.13g}" for _ in want] != want
    print(f"published states and numbers: {len(PUBLISHED_STATES) + len(PUBLISHED_NUMBERS)} checks, {failures} differ")

    text = LIBRARY.read_text()
    for name, steps, p, m in (("X_STREAM", STREAM, P1, M1), ("Y_STREAM", STREAM, P2, M2),
                              ("X_SUBSTREAM", SUBSTREAM, P1, M1), ("Y_SUBSTREAM", SUBSTREAM, P2, M2)):
        body = re.search(rf"^priv const {name}: \[u64; 9\] = \[(.*?)\]", text, re.M | re.S)
        same = body is not None and [int(v) for v in re.findall(r"\d+", body[1])] == matrix(steps, p, m)
        failures += not same
        print(f"rng.blood: {name} {'agrees' if same else 'DIFFERS'}")

    for name, make in (("fast_rng_vectors", fast), ("slow_rng_vectors", slow)):
        want, got = recorded(name), make()
        differ = sum(a != b for a, b in zip(want, got)) + abs(len(want) - len(got))
        failures += differ
        print(f"{name}: {len(got)} checksums, {differ} differ")
    return 1 if failures else 0


if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]:
        sys.exit(check())
    if sys.argv[1:]:
        sys.exit(__doc__)
    print(function("fast_rng_vectors", fast()))
    print()
    print(function("slow_rng_vectors", slow()))
