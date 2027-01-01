"""The test vectors of pyheap_tests.blood, made with Python's heapq and SimPy's PriorityItem.

Each vector is a sequence of pushes and pops, made from its seed by the generator that
pyheap_tests.blood has too. Its checksum is one number: the upper 32 bits cover the popped
entries in order, the lower 32 bits the heap array that is left at the end.

Usage: python -I pyheap_vectors.py           prints the two functions with the literals, to be
                                             pasted between the markers in pyheap_tests.blood
       python -I pyheap_vectors.py --check   computes the checksums again, with the C heapq and
                                             with the pure Python one, and compares them with
                                             the literals in pyheap_tests.blood; exits 1 if any
                                             differs
"""
import heapq
import importlib.util
import pathlib
import re
import struct
import sys

from simpy import PriorityItem

MASK = (1 << 64) - 1

# The fast vectors have the seeds 0 to FAST - 1. The slow ones follow in blocks, with one
# checksum for each block.
FAST, FAST_OPS = 256, 200
BLOCKS, BLOCK, SLOW_OPS = 20, 500, 1000

# A sequence uses the first 1 to 8 of these. Zero and minus zero are equal, and NaN is not
# less than anything.
LEVELS = [1.0, 2.0, 0.0, -0.0, -1.5, 0.1, 1e300, struct.unpack("<d", struct.pack("<Q", 0x7FF8 << 48))[0]]

# Goes into the checksum for a pop from an empty heap.
EMPTY = MASK

TESTS = pathlib.Path(__file__).resolve().parent.parent / "src" / "pyheap_tests.blood"


class Gen:
    def __init__(self, seed):
        self.state = seed

    def pick(self, n):
        self.state = (self.state * 6364136223846793005 + 1442695040888963407) & MASK
        return (self.state >> 33) % n


def mix(h, x):
    y = ((h ^ x) * 6364136223846793005) & MASK
    return y ^ (y >> 32)


def mix_entry(h, entry):
    bits = struct.unpack("<Q", struct.pack("<d", entry.priority))[0]
    return mix(mix(h, bits), entry.item)


def checksum(hq, seed, max_ops):
    g = Gen(seed)
    ops = 1 + g.pick(max_ops)
    levels = 1 + g.pick(len(LEVELS))
    pushes = 4 + g.pick(4)  # of 8 operations
    heap = []
    popped = 0
    for i in range(ops):
        if g.pick(8) < pushes:
            hq.heappush(heap, PriorityItem(LEVELS[g.pick(levels)], i))
        elif heap:
            popped = mix_entry(popped, hq.heappop(heap))
        else:
            popped = mix(popped, EMPTY)
    left = 0
    for entry in heap:
        left = mix_entry(left, entry)
    return (popped & 0xFFFFFFFF) << 32 | left & 0xFFFFFFFF


def fast(hq):
    return [checksum(hq, seed, FAST_OPS) for seed in range(FAST)]


def slow(hq):
    sums = []
    for block in range(BLOCKS):
        h = 0
        for i in range(BLOCK):
            h = mix(h, checksum(hq, FAST + block * BLOCK + i, SLOW_OPS))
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


def pure_heapq():
    """The heapq of the standard library without its C accelerator."""
    accelerator = sys.modules.get("_heapq")
    sys.modules["_heapq"] = None
    try:
        spec = importlib.util.find_spec("heapq")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    finally:
        if accelerator is None:
            del sys.modules["_heapq"]
        else:
            sys.modules["_heapq"] = accelerator
    assert module.heappop is not heapq.heappop
    return module


def check():
    failed = False
    for kind, hq in (("heapq", heapq), ("heapq without C", pure_heapq())):
        for name, make in (("fast_heap_vectors", fast), ("slow_heap_vectors", slow)):
            want, got = recorded(name), make(hq)
            differ = sum(a != b for a, b in zip(want, got)) + abs(len(want) - len(got))
            print(f"{kind}: {name}: {len(got)} checksums, {differ} differ")
            failed = failed or differ > 0
    return 1 if failed else 0


if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]:
        sys.exit(check())
    if sys.argv[1:]:
        sys.exit(__doc__)
    print(function("fast_heap_vectors", fast(heapq)))
    print()
    print(function("slow_heap_vectors", slow(heapq)))
