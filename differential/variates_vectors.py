"""The quantiles of variates_vectors_tests.blood, computed to 40 digits with mpmath.

Every row is one distribution of variates.blood, with its quantile at each of the POINTS,
rounded once, to the nearest double. The parameters and the points are the doubles that Blood
has. The quantiles of the normal and the gamma distribution are roots of mpmath's distribution
functions; each root is accepted only if the function changes sign within 1e-25 of it. The
others are the closed formulas. Nothing here is taken from variates.blood.

Needs mpmath, which .venv does not have: use a Python that has it.

Usage: python -I variates_vectors.py           prints variates_vectors_tests.blood
       python -I variates_vectors.py --check   computes the file again and compares; exits 1 if
                                               it differs
"""
import pathlib
import struct
import sys

import mpmath
from mpmath import mp, mpf

mp.dps = 40

TESTS = pathlib.Path(__file__).resolve().parent.parent / "src" / "variates_vectors_tests.blood"

STEP = 1.0 / 4294967088.0  # The least number that the generator gives.
MASK = (1 << 64) - 1


def random_uniforms(count):
    state, out = 20021101, []
    for _ in range(count):
        state = (state * 6364136223846793005 + 1442695040888963407) & MASK
        out.append((1 + (state >> 32) % 4294967087) * STEP)
    return out


POINTS = [
    1e-300, 1e-100, 1e-20, 2.0 ** -53, 1e-13,
    # Either side of exp(-25), where the normal quantile changes its formula.
    1.3887943864964e-11, 1.3887943864965e-11,
    STEP, 2 * STEP, 1e-6, 0.001, 0.025,
    # Either side of 0.075 and 0.925, where it does so again.
    0.0749999999, 0.0750000001, 0.9249999999, 0.9250000001,
    0.25, 0.5, 0.5 + 2.0 ** -53, 0.75, 0.975, 0.999, 1 - 1e-6,
    1 - 2 * STEP, 1 - STEP, 1 - 1e-13, 1 - 2.0 ** -53,
] + random_uniforms(33)


def root(f, guess):
    x = mpmath.findroot(f, guess, tol=mpf(10) ** -70, maxsteps=200, verify=False)
    near = mpf(10) ** -25
    assert f(x * (1 - near)) * f(x * (1 + near)) < 0, (guess, x)
    return x


def std_normal(u):
    if u == 0.5:
        return mpf(0)
    # Solved in the tail that is small, where the function has its digits.
    tail = min(mpf(u), 1 - mpf(u))
    r = mpmath.sqrt(-2 * mpmath.log(tail))
    z = root(lambda t: mpmath.log(mpmath.erfc(t / mpmath.sqrt(2)) / 2) - mpmath.log(tail),
             mpmath.sqrt(2) * mpmath.erfinv(1 - 2 * tail) if tail > 1e-15 else r - mpmath.log(r * mpmath.sqrt(2 * mp.pi)) / r)
    return z if u > 0.5 else -z


def std_gamma(shape, u):
    a, lower = mpf(shape), mpf(u) <= 0.5
    tail = mpf(u) if lower else 1 - mpf(u)
    # P(x) < x^a / gamma(a + 1), so the root is above this.
    floor = mpmath.exp((mpmath.log(mpf(u)) + mpmath.loggamma(a + 1)) / a)

    def cdf_tail(x):
        return mpmath.gammainc(a, 0, x, regularized=True) if lower else mpmath.gammainc(a, x, mpmath.inf, regularized=True)

    # A bracket, halved until Newton is safe.
    low, high = floor, max(2 * floor, a, mpf(1))
    while (cdf_tail(high) < tail) == lower:
        high *= 2
    if low < mpf(10) ** -45:
        return low  # The next factor is 1 + x a / (a + 1) at most.
    for _ in range(40):
        middle = mpmath.sqrt(low * high)
        if (cdf_tail(middle) < tail) == lower:
            low = middle
        else:
            high = middle
        if high / low < 1 + mpf(10) ** -4:
            break
    t = mpmath.log(low)
    logs = lambda t: mpmath.log(cdf_tail(mpmath.exp(t)) / tail)
    for _ in range(12):
        x = mpmath.exp(t)
        slope = mpmath.exp(a * t - x - mpmath.loggamma(a)) / cdf_tail(x)
        step = logs(t) / (slope if lower else -slope)
        t -= step
        if abs(step) < mpf(10) ** -30:
            break
    near = mpf(10) ** -25
    assert logs(t - near) * logs(t + near) < 0, (shape, u)
    return mpmath.exp(t)


def triangular(low, mode, high, u):
    low, mode, high, u = map(mpf, (low, mode, high, u))
    if u * (high - low) <= mode - low:
        return low + mpmath.sqrt(u * (high - low) * (mode - low))
    return high - mpmath.sqrt((1 - u) * (high - low) * (high - mode))


NORMAL = {}


def normal(u):
    if u not in NORMAL:
        NORMAL[u] = std_normal(u)
    return NORMAL[u]


KINDS = {
    "uniform": lambda low, high, u: mpf(low) + (mpf(high) - mpf(low)) * mpf(u),
    "exponential": lambda mean, u: -mpf(mean) * mpmath.log1p(-mpf(u)),
    "triangular": triangular,
    "weibull": lambda shape, scale, u: mpf(scale) * (-mpmath.log1p(-mpf(u))) ** (1 / mpf(shape)),
    "normal": lambda mean, deviation, u: mpf(mean) + mpf(deviation) * normal(u),
    "lognormal": lambda mean, deviation, u: mpmath.exp(mpf(mean) + mpf(deviation) * normal(u)),
    "erlang": lambda stages, mean, u: mpf(mean) * std_gamma(stages, u),
    "gamma": lambda shape, scale, u: mpf(scale) * std_gamma(shape, u),
}

ROWS = [
    ("uniform", 0.0, 1.0), ("uniform", -3.0, 7.0), ("uniform", 2.5, 2.75),
    ("exponential", 1.0), ("exponential", 0.1),
    ("triangular", 0.0, 1.0, 4.0), ("triangular", -2.0, -2.0, 3.0), ("triangular", 1.0, 5.0, 5.0), ("triangular", -1.0, 0.1, 2.0),
    ("weibull", 1.0, 1.0), ("weibull", 0.1, 1.0), ("weibull", 0.5, 2.0), ("weibull", 1.5, 3.0), ("weibull", 3.7, 0.1),
    ("normal", 0.0, 1.0), ("normal", 10.0, 2.5),
    ("lognormal", 0.0, 1.0), ("lognormal", 3.0, 0.25), ("lognormal", -2.0, 2.0),
    ("erlang", 1, 1.0), ("erlang", 2, 0.5), ("erlang", 5, 3.0), ("erlang", 30, 1.0), ("erlang", 1000, 1.0),
    ("gamma", 0.01, 1.0), ("gamma", 0.1, 1.0), ("gamma", 0.5, 2.0), ("gamma", 0.99, 1.0), ("gamma", 1.01, 1.0),
    ("gamma", 2.5, 1.5), ("gamma", 9.99, 1.0), ("gamma", 10.0, 1.0), ("gamma", 10.01, 1.0), ("gamma", 75.3, 2.0),
    ("gamma", 1234.5, 1.0), ("gamma", 1000000.0, 1.0),
]


def bits(x):
    # float() of an mpf rounds to nearest. A subnormal might be rounded twice; none occurs.
    assert float(x) == 0.0 or abs(float(x)) >= sys.float_info.min, x
    return struct.unpack("<Q", struct.pack("<d", float(x)))[0]


def table(values):
    lines = []
    for at in range(0, len(values), 5):
        lines.append("        " + ", ".join(f"0x{v:016x}" for v in values[at:at + 5]) + ",")
    return lines


def name(row):
    return "_".join([row[0]] + [str(p).replace("-", "m").replace(".", "p").replace("p0", "") if str(p).endswith(".0") else str(p).replace("-", "m").replace(".", "p") for p in row[1:]])


def generate():
    out = [
        "namespace simpulse",
        "",
        "// The output of `python -I differential/variates_vectors.py`. Do not edit it.",
        "",
        "// The points, as the bits of doubles.",
        "priv fn quantile_points() -> Vec<u64> {",
        "    [",
        *table([bits(p) for p in POINTS]),
        "    ]",
        "}",
    ]
    for row in ROWS:
        kind, params = row[0], row[1:]
        out += [
            "",
            f"// {kind}({', '.join(map(str, params))})",
            f"priv fn quantiles_{name(row)}() -> Vec<u64> {{",
            "    [",
            *table([bits(KINDS[kind](*params, u)) for u in POINTS]),
            "    ]",
            "}",
        ]
        print(kind, params, file=sys.stderr, flush=True)
    return "\n".join(out) + "\n"


if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]:
        same = generate() == TESTS.read_text()
        print(f"variates_vectors_tests.blood: {len(ROWS)} distributions at {len(POINTS)} points: {'agrees' if same else 'DIFFERS'}")
        sys.exit(0 if same else 1)
    if sys.argv[1:]:
        sys.exit(__doc__)
    sys.stdout.write(generate())
