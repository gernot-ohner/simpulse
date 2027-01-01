"""Writes t_quantile_table_tests.blood: high-precision critical values of Student's t.

    python3 -I verification/stats/t_quantiles.py           # rewrites the table
    python3 -I verification/stats/t_quantiles.py --check   # fails if the committed table differs
    python3 -I verification/stats/t_quantiles.py --band    # the band of the coverage test

Standard library only. The method shares nothing with stats.blood: for a whole number of
degrees of freedom the distribution function is a finite trigonometric sum (Abramowitz and
Stegun 26.7.3 and 26.7.4), evaluated here with 60 decimal digits and inverted by Newton's
method. The sum has df/2 terms, so for df >= 10^9 the Cornish-Fisher expansion around the
normal quantile (26.7.5) takes over; at df = 10^6 the two are required to agree.

A level such as 0.95 is not a double. The table belongs to the double that Blood reads for the
same literal, and that double is converted exactly.
"""

import sys
from decimal import Decimal, getcontext
from fractions import Fraction
from math import comb
from pathlib import Path

getcontext().prec = 60
D = Decimal
TARGET = Path(__file__).resolve().parents[2] / "src" / "t_quantile_table_tests.blood"

LEVELS = [0.01, 0.5, 0.8, 0.9, 0.95, 0.98, 0.99, 0.995, 0.999, 0.9999, 0.999999, 0.999999999999]
DFS = list(range(1, 41)) + [49, 50, 60, 63, 64, 65, 80, 98, 99, 100, 101, 102, 120, 199, 200, 499, 999, 1000, 9999, 10000, 100001, 1000000]
HUGE_DFS = [10**9, 10**12]


def arctan(x):
    halvings = 0
    while abs(x) > D("0.01"):
        x = x / (1 + (1 + x * x).sqrt())
        halvings += 1
    total, power, k = D(0), x, 1
    while abs(power) > D("1e-65"):
        total += power / k if k % 4 == 1 else -power / k
        power *= x * x
        k += 2
    return total * 2**halvings


PI = 4 * arctan(D(1))


def within(t, df):
    """P(|T| <= t)."""
    cos2 = D(df) / (df + t * t)
    sin = t / (df + t * t).sqrt()
    if df % 2 == 0:
        term = total = D(1)
        for k in range(2, df - 1, 2):
            term *= cos2 * (k - 1) / k
            total += term
        return sin * total
    theta = arctan(t / D(df).sqrt())
    if df == 1:
        return 2 * theta / PI
    term = total = cos2.sqrt()
    for k in range(3, df - 1, 2):
        term *= cos2 * (k - 1) / k
        total += term
    return 2 / PI * (theta + sin * total)


def density_factor(df):
    """The density of T at 0."""
    x = 1 / PI if df % 2 else 1 / D(8).sqrt()
    # f_{n+2}(0) / f_n(0) = (n + 1) / n * sqrt(n / (n + 2)); the roots telescope.
    start = 1 if df % 2 else 2
    for n in range(start, df, 2):
        x = x * (n + 1) / n
    return x * (D(start) / df).sqrt()


def normal_quantile(level):
    """z with P(|Z| <= z) = level, by Newton from the left on a concave function."""
    z = D(0)
    for _ in range(400):
        term = total = z
        k = 1
        while term > D("1e-62"):
            term *= z * z / (2 * k + 1)
            total += term
            k += 1
        density = (-z * z / 2).exp() / (2 * PI).sqrt()
        step = (level / 2 - density * total) / density
        z += step
        if abs(step) < D("1e-50"):
            return z
    raise ArithmeticError("no convergence")


def cornish_fisher(level, df):
    x, n = normal_quantile(level), D(df)
    return (
        x
        + (x**3 + x) / (4 * n)
        + (5 * x**5 + 16 * x**3 + 3 * x) / (96 * n**2)
        + (3 * x**7 + 19 * x**5 + 17 * x**3 - 15 * x) / (384 * n**3)
        + (79 * x**9 + 776 * x**7 + 1482 * x**5 - 1920 * x**3 - 945 * x) / (92160 * n**4)
    )


def quantile(level, df, factor):
    # The distribution function is concave for t > 0, so Newton's method converges from any
    # point; a good start only saves time.
    t = cornish_fisher(level, df) if df > 200 else D(1)
    for _ in range(2000):
        density = factor * (-(D(df) + 1) / 2 * (1 + t * t / df).ln()).exp()
        step = (level - within(t, df)) / (2 * density)
        t += step
        if abs(step) < D("1e-40") * t:
            return t
    raise ArithmeticError("no convergence")


def coverage_band(trials, rate, error):
    """The smallest and largest count k with P(X <= k) > error/2 and P(X >= k) > error/2."""
    p = [comb(trials, k) * rate**k * (1 - rate) ** (trials - k) for k in range(trials + 1)]
    low, below = 0, p[0]
    while below <= error / 2:
        low += 1
        below += p[low]
    high, above = trials, p[trials]
    while above <= error / 2:
        high -= 1
        above += p[high]
    return low, high


def table():
    exact = [D(level) for level in LEVELS]
    rows = []
    for df in DFS:
        factor = density_factor(df)
        values = [quantile(level, df, factor) for level in exact]
        rows.append((df, values))
        if df == 10**6:
            for level, t in zip(exact, values):
                assert abs(cornish_fisher(level, df) / t - 1) < D("1e-20"), (level, df)
    for df in HUGE_DFS:
        rows.append((df, [cornish_fisher(level, df) for level in exact]))
    # Two published values (any printed t table).
    known = {df: values for df, values in rows}
    assert abs(known[10][4] - D("2.228")) < D("0.0005") and abs(known[30][6] - D("2.750")) < D("0.0005")

    out = [
        "namespace simpulse",
        "",
        "// Written by verification/stats/t_quantiles.py; do not edit by hand.",
        "// Row by row: the degrees of freedom, then the t with P(|T| <= t) = level for each level.",
        "",
        "priv fn t_table_levels() -> Vec<f64> {",
        "    [" + ", ".join(repr(x) for x in LEVELS) + "]",
        "}",
        "",
        "priv fn t_table() -> Vec<f64> {",
        "    [",
    ]
    for i, (df, values) in enumerate(rows):
        comma = "," if i + 1 < len(rows) else ""
        out.append(f"        {df}.0, " + ", ".join(plain(v) for v in values) + comma)
    out += ["    ]", "}", ""]
    return "\n".join(out)


def plain(v):
    """The nearest double, in digits and without an exponent."""
    text = format(D(repr(float(v))), "f")
    return text if "." in text else text + ".0"


if __name__ == "__main__":
    if "--band" in sys.argv:
        print(coverage_band(1000, Fraction(95, 100), Fraction(1, 10**6)))
        sys.exit()
    text = table()
    if "--check" in sys.argv:
        sys.exit(0 if TARGET.read_text() == text else "t_quantile_table_tests.blood is out of date")
    TARGET.write_text(text)
