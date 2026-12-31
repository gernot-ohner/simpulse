#!/usr/bin/env python3
"""Fails if a public item of the library has no doc comment.

What `blood map --docs` and `blood show --docs` print for simpulse is the documentation that
users of the package see, so every public function, type and trait needs a `///` comment, and so
does every public field, enum variant and trait method. `blood lint` has no rule for that.
Impls and test files are left out.

Run from anywhere:  ci/check_api_docs.py
BLOOD chooses the compiler (default: blood).
"""

import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PACKAGE = "simpulse"


def blood(*args):
    run = subprocess.run(
        [os.environ.get("BLOOD", "blood"), *args], cwd=ROOT, capture_output=True, text=True, timeout=300
    )
    if run.returncode != 0:
        sys.exit(f"blood {' '.join(args)} failed:\n{run.stdout}{run.stderr}")
    return json.loads(run.stdout)


def bare_members(name, text):
    """The public members of a type or trait that have no doc comment, and how many it has."""
    if "\nMembers:\n" not in text:
        return [], 0
    # A member is indented by two spaces, and the further lines of its doc comment by four.
    lines = re.findall(r"^  (?! |priv )(.+)$", text.split("\nMembers:\n", 1)[1], re.M)
    bare = [re.match(r"(?:fn )?(\w+)", line)[1] for line in lines if "  // " not in line]
    return [f"{name}.{member}" for member in bare], len(lines)


listing = blood("map", "--json", "--docs", "--sig", f"{PACKAGE}.*")
if listing["skipped"]:
    sys.exit(f"blood map left out {listing['skipped']} items")
items = [
    item
    for item in listing["sigs"]
    if item["visibility"] == "pub" and item["kind"] != "impl" and not item["file"].endswith("_tests.blood")
]
bare = [item["name"] for item in items if not item.get("doc", "").strip()]
types = [item["name"] for item in items if item["kind"] in ("struct", "enum", "trait")]
members = 0
for shown in blood("show", "--json", "--docs", *types)["items"] if len(types) > 1 else []:
    missing, count = bare_members(shown["name"], shown["text"])
    bare += missing
    members += count
if not items or not members:
    sys.exit(f"found no public items of {PACKAGE}: has the output of blood map or blood show changed?")
if bare:
    print("public, but without a doc comment (///):", file=sys.stderr)
    for name in bare:
        print(f"  {name}", file=sys.stderr)
    sys.exit(1)
print(f"all {len(items)} public items of {PACKAGE} and their {members} public members have a doc comment")
