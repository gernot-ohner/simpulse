#!/usr/bin/env python3
"""Fails when the documentation says something about code that is not so.

  ci/check_docs.py          needs `blood` on PATH, or BLOOD=path

1. In the pages of REQUIRED, a code block after one of these comments is compared with the repository:
     <!-- code: PATH -->            the block is the whole file
     <!-- code: PATH as NAME -->    the same, but for the namespace, which is NAME in the block
     <!-- part of: PATH -->         the block is a run of lines of the file, indentation aside
     <!-- output of: ENTRY -->      the block is what `blood run ENTRY` prints
     <!-- part of output of: ENTRY -->   the block is a run of lines of that
2. Every name of the library in simpy-to-simpulse.md exists in `blood map --sig 'simpulse.*'`: functions,
   types, variants and public fields. The SimPy column and Python blocks are left out.
3. Every piece of code in the simpulse column of that page is in docs/code, word for word. That is a
   package of the workspace, so `blood check` has compiled it.
4. Every example in a doc comment of the library is in docs/code, paragraph by paragraph and indentation aside,
   and the one of `simpulse.Model` is the README's first model, whole.
5. In docs/code and in the examples, a process that goes to its last state calls `sim.end` first, as the
   documentation says it should. The last state is the one that `step` only returns again, `.Gone => Actor.Gone`.
6. The install command of the README, with a clone of the last commit in place of GitHub, gives a new
   package in which `blood check` accepts the first model.
7. The version of `package.blood` is the one in the install command, in every sentence "simpulse is at
   version ..." and in the tag command of docs/maintaining.md, and the README asks for the Blood version
   that `workspace.blood` pins.

ci/check_docs_tests.py plants a fault for each check.
"""
import difflib
import functools
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
README = 'README.md'
TABLE = 'docs/simpy-to-simpulse.md'
GUIDE = 'docs/porting-from-simpy.md'
CONCEPTS = 'docs/concepts.md'
SHOP = 'examples/job_shop/README.md'
LINE = 'examples/flow_line/README.md'
EXPERIMENTS = 'docs/experiments.md'
CODE = 'docs/code'
SECURITY = 'SECURITY.md'
MAINTAINING = 'docs/maintaining.md'
# Each of these says which version simpulse is at.
VERSIONED = [README, SECURITY, GUIDE, TABLE]
# Without these the first check would pass on a page that has lost its comments.
REQUIRED = {
    README: ['code: docs/code/main.blood', 'output of: shop.main'],
    TABLE: ['part of: docs/code/machine_tests.blood', 'part of: docs/code/patience_tests.blood'],
    GUIDE: ['part of: examples/job_shop/shop.blood', 'part of: docs/code/breakdown_tests.blood', 'part of: docs/code/recipes_tests.blood',
            'part of: docs/code/buffer_tests.blood', 'part of: examples/flow_line/shop.blood'],
    CONCEPTS: ['code: docs/code/calendar.blood as app', 'output of: shop.calendar.main'],
    SHOP: ['output of: job_shop.main'],
    LINE: ['output of: flow_line.main', 'part of: examples/flow_line/shop.blood'],
    EXPERIMENTS: ['part of: examples/mmc/clinic.blood', 'output of: mmc.main', 'part of: examples/flow_line/figures.blood', 'part of: examples/flow_line/shop.blood',
                  'part of output of: flow_line.main'],
}
# The folder of the library's own files, which package.blood names in `src`.
SRC = 'src'
# The file whose doc comment has the README's first model.
STARTER = 'src/model.blood'
# Indented lines of doc comments that show text and not Blood.
NOT_CODE = ['time priority sequence kind process resource detail']

MARKER = re.compile(r'^<!-- (code|part of output of|part of|output of): (\S+)(?: as (\w+))? -->$')
FENCE = re.compile(r'^```(\w*)$')
# What a variable of this name is in the examples.
RECEIVERS = {'sim': 'Sim', 'm': 'Model', 'c': None, 'report': 'Report', 'stream': 'RngStream', 'experiment': 'Experiment', 'results': 'Results'}
# Variants that are not the library's.
STANDARD = {'Some', 'None', 'Ok', 'Err'}


# --- 1. Blocks that are copies ---

def dedent(lines):
    return [line.strip() for line in lines]


def embed_problems(page, text, read, run):
    """`read` gives the text of a file of the repository, `run` what a program prints."""
    lines = text.split('\n')
    problems = []
    for i, line in enumerate(lines):
        if not re.match(r'^<!-- [\w ]+: ', line):
            continue
        where = f'{page}:{i + 1}'
        marker = MARKER.match(line)
        if not marker:
            problems.append(f'{where}: a comment that this script does not know: {line}')
            continue
        if i + 1 == len(lines) or not FENCE.match(lines[i + 1]) or '```' not in lines[i + 2:]:
            problems.append(f'{where}: no code block follows {line}')
            continue
        block = lines[i + 2:lines.index('```', i + 2)]
        kind, source, namespace = marker.groups()
        want = (run(source) if kind.endswith('output of') else read(source)).rstrip('\n').split('\n')
        if kind.startswith('part of'):
            have, inside = dedent(block), dedent(want)
            if not have or not any(inside[k:k + len(have)] == have for k in range(len(inside))):
                missing = next((b for b in have if b not in inside), 'the lines are there, but not in this order')
                problems.append(f'{where}: not a part of {source}: {missing}')
            continue
        if kind == 'output of':
            block, want = [line.rstrip() for line in block], [line.rstrip() for line in want]
        if namespace:
            want[0] = f'namespace {namespace}'
        if block != want:
            diff = '\n'.join(difflib.unified_diff(want, block, source, f'{page}, the block', lineterm='', n=0))
            problems.append(f'{where}: the block differs from {source}\n{diff}')
    return problems


def missing_markers(page, text, required):
    return [f'{page}: the block <!-- {marker} --> is gone' for marker in required if f'<!-- {marker} -->' not in text]


# --- 2. Names ---

def variants_in(source):
    """The variants of the enums in a source text, one to a line or all on the line of the enum."""
    on_one_line = ','.join(re.findall(r'\benum \w+ \{ (.*) \}$', source, re.M))
    return set(re.findall(r'^    ([A-Z]\w*)\b.*,$', source, re.M)) | set(re.findall(r'(?:^|, *)([A-Z]\w*)', on_one_line))


class Library:
    """The public names of simpulse. `signatures` is what `blood map --sig` prints, `sources` what `blood show`
    prints for the types."""

    def __init__(self, signatures, sources):
        self.functions = set(re.findall(r'^  pub fn simpulse\.([\w.]+)', signatures, re.M))
        self.types = {name: set() for name in self.type_names(signatures)}
        if not self.functions or not self.types:
            sys.exit("no names in what `blood map --sig 'simpulse.*'` printed")
        for name in self.functions:
            owner, _, member = name.rpartition('.')
            if owner in self.types:
                self.types[owner].add(member)
        self.variants = set(STANDARD)
        for section in re.split(r'^// simpulse\.', sources, flags=re.M)[1:]:
            name = re.match(r'[\w.]+', section).group()
            body = re.findall(r'^ *\d+ \| (.*)$', section, re.M)
            variants = variants_in('\n'.join(body))
            fields = {m.group(1) for line in body if (m := re.match(r'    (?:pub (\w+):|)', line)) and m.group(1)}
            methods = {m.group(1) for line in body if (m := re.match(r'    fn (\w+)', line))}
            fields |= {field for line in body for field in re.findall(r'\{ pub (\w+):', line)}
            self.types.setdefault(name, set()).update(variants | fields | methods)
            self.variants |= variants

    @staticmethod
    def type_names(signatures):
        return re.findall(r'^  pub (?:linear )?(?:struct|enum|trait) simpulse\.([\w.]+)', signatures, re.M)


def unknown_names(code, library, own=frozenset()):
    """The names in a piece of code that the library does not have. `own` are the types and variants of the examples."""
    unknown = set()
    for name, member in re.findall(r'\bsimpulse\.(\w+)(?:\.(\w+))?', code):
        if name not in library.types and name not in library.functions:
            unknown.add(f'simpulse.{name}')
        elif member and member not in library.types.get(name, ()):
            unknown.add(f'simpulse.{name}.{member}')
    for name, member in re.findall(r'(?<![\w.])([A-Z]\w*)\.(\w+)', code):
        if name not in own and member not in library.types.get(name, ()):
            unknown.add(f'{name}.{member}')
    for variant in re.findall(r'(?<![\w.)\]])\.([A-Z]\w*)', code):
        if variant not in library.variants and variant not in own:
            unknown.add(f'.{variant}')
    for receiver, member in re.findall(r'\b(\w+)\.(?=([a-z]\w*))', code):
        owner = RECEIVERS.get(receiver)
        if owner and member not in library.types.get(owner, ()):
            unknown.add(f'{receiver}.{member}')
    return sorted(unknown)


def cells(line):
    """The cells of a line of a table. `\\|` is a character of a cell."""
    return [cell.strip().replace('\\|', '|') for cell in re.split(r'(?<!\\)\|', line.strip())[1:-1]]


def spans(text):
    return re.findall(r'`([^`]+)`', text)


def parse(text):
    """Yields (line number, kind, text) for each part of a page that can name the library: a 'block' of
    Blood, a line of 'prose', the 'simpulse' column, and the 'notes', which are any other column but SimPy's."""
    language, header = None, None
    for number, line in enumerate(text.split('\n'), 1):
        fence = re.match(r'^```(\w*)', line)
        if fence:
            language = None if language is not None else fence.group(1)
        elif language is not None:
            if language != 'python':
                yield number, 'block', line
        elif not line.startswith('|'):
            header = None
            yield number, 'prose', line
        elif header is None:
            header = cells(line)
        elif not re.match(r'^[|\s:-]+$', line):
            for title, cell in zip(header, cells(line)):
                if not title.startswith('SimPy'):
                    yield number, 'simpulse' if title == 'simpulse' else 'notes', cell


def name_problems(page, text, library, own=frozenset()):
    problems = []
    for number, kind, part in parse(text):
        for code in [part.split('//')[0]] if kind == 'block' else spans(part):
            unknown = unknown_names(code, library, own)
            if unknown:
                problems.append(f'{page}:{number}: the library has no {", ".join(unknown)}: {code.strip()}')
    return problems


# --- 3. Code that has been compiled ---

def compiled_problems(page, text, sources):
    code = '\n'.join(re.sub(r'//.*', '', source) for source in sources)
    problems, seen = [], 0
    for number, kind, part in parse(text):
        for span in spans(part) if kind == 'simpulse' else []:
            seen += 1
            if not re.search(r'(?<!\w)' + re.escape(span) + r'(?!\w)', code):
                problems.append(f'{page}:{number}: not in {CODE}, so nothing compiles it: {span}')
    if not seen:
        problems.append(f'{page}: no table with a simpulse column')
    return problems


# --- 4. Doc comments ---

def doc_examples(source):
    """The indented parts of the doc comments, each with the number of its first line and with its blank lines."""
    examples, block = [], []
    for number, line in enumerate(source.split('\n') + [''], 1):
        text = re.match(r'^\s*///(?: {5}(.*)|\s*)$', line)
        if text and (text.group(1) is not None or block):
            block.append((number, text.group(1) or ''))
            continue
        while block and not block[-1][1]:
            block.pop()
        if block:
            examples.append((block[0][0], [line for _, line in block]))
        block = []
    return examples


def doc_problems(path, source, sources):
    problems = []
    inside = [dedent(code.split('\n')) for code in sources]
    for first, block in doc_examples(source):
        start = 0
        for i in range(len(block) + 1):
            if i < len(block) and block[i]:
                continue
            have = dedent(block[start:i])
            found = any(code[k:k + len(have)] == have for code in inside for k in range(len(code)))
            if not found and have != NOT_CODE:
                problems.append(f'{path}:{first + start}: an example that is not in {CODE}, so nothing compiles it:\n' + '\n'.join(have))
            start = i + 1
    return problems


def starter_problems(path, source, program):
    want = program.rstrip('\n').split('\n')
    blocks = [block for _, block in doc_examples(source)]
    if want in blocks:
        return []
    longest = max(blocks, key=len, default=[])
    diff = '\n'.join(difflib.unified_diff(want, longest, f'{CODE}/main.blood', f'{path}, the doc comment', lineterm='', n=0))
    return [f'{path}: no doc comment has the first model of the README\n{diff}']


# --- 5. The end of a process ---

def ending_problems(path, source):
    lines = [line.strip() for line in source.split('\n')]
    last = {f'{enum}.{state}' for line in lines for state, enum, again in re.findall(r'^\.(\w+) => (\w+)\.(\w+),?$', line) if state == again}
    return [
        f'{path}:{i + 1}: goes to the last state without `sim.end(pid, ..)` in the line before: {line}'
        for i, line in enumerate(lines)
        if (goes := re.search(r'(?:^|\breturn )(\w+\.\w+)(?: \})?$', line)) and goes[1] in last and 'sim.end(pid, ' not in lines[i - 1] + line
    ]


# --- 6. The install command ---

def install_flags(text):
    """What follows the address in the first `blood pkg add` of the page, or None if there is no such line."""
    command = re.search(r'^blood pkg add github:\S+@v\S+(.*)$', text, re.M)
    return command.group(1).split() if command else None


def install_problems(page, text, blood):
    flags = install_flags(text)
    if flags is None:
        return [f'{page}: no line `blood pkg add github:...@v...`']
    with tempfile.TemporaryDirectory() as folder:
        def run(*args, cwd=folder):
            done = subprocess.run(args, cwd=cwd, capture_output=True, text=True, timeout=300, env={**os.environ, 'BLOOD_PKG_ALLOW_LOCAL': '1'})
            return done.returncode, done.stdout + done.stderr
        clone = f'{folder}/simpulse.git'
        head = run('git', 'rev-parse', 'HEAD', cwd=ROOT)[1].strip()
        shop = f'{folder}/shop'
        steps = [
            (['git', 'clone', '-q', '--bare', str(ROOT), clone], folder),
            ([blood, 'new', 'shop'], folder),
            ([blood, 'pkg', 'add', f'file://{clone}', '--name', 'simpulse', '--rev', head, *flags], shop),
            ([blood, 'check'], shop),
        ]
        for command, cwd in steps:
            if command[1:] == ['check']:
                Path(shop, 'main.blood').write_text((ROOT / CODE / 'main.blood').read_text())
            code, output = run(*command, cwd=cwd)
            if code != 0:
                return [f'{page}: the install command does not work in a new package: {" ".join(command[1:4])} failed\n{output}']
    return []


# --- 7. The versions ---

# A version as a page writes it, with what may follow the numbers, so that 0.1.0-rc1 and 0.1.0.1 are not read as 0.1.0.
VERSION = r'\d+(?:\.\d+)*(?:-\w+(?:\.\w+)*)?'

def version_problems(version, toolchain, pages):
    """`pages` has the text of README, MAINTAINING and the pages of VERSIONED, by path."""
    problems = []
    for page, text in pages.items():
        said = re.findall(rf'simpulse is at version ({VERSION})', text)
        if page in VERSIONED and not said:
            problems.append(f'{page}: no sentence "simpulse is at version ..."')
        problems += [f'{page}: says version {other}, and package.blood has {version}' for other in said if other != version]
        problems += [f'{page}: the install command has v{other}, and package.blood has {version}'
                     for other in re.findall(rf'blood pkg add \S+?/simpulse@v({VERSION})', text) if other != version]
    if f'You need Blood {toolchain}.' not in pages[README]:
        problems.append(f'{README}: no sentence "You need Blood {toolchain}.", the version that workspace.blood pins')
    tags = re.findall(rf'git tag v({VERSION}) && git push origin v({VERSION})', pages[MAINTAINING])
    others = [f'v{a} and v{b}' for a, b in tags if (a, b) != (version, version)]
    if (version, version) not in tags:
        problems.append(f'{MAINTAINING}: no command `git tag v{version} && git push origin v{version}`' + (f', but one for {", ".join(others)}' if others else ''))
    elif others:
        problems.append(f'{MAINTAINING}: a tag command for {", ".join(others)} too, and package.blood has {version}')
    return problems


def main():
    blood = os.environ.get('BLOOD', 'blood')

    def call(*args):
        done = subprocess.run([blood, *args], cwd=ROOT, capture_output=True, text=True, timeout=300)
        if done.returncode != 0:
            sys.exit(f'blood {" ".join(args)} failed:\n{done.stdout}{done.stderr}')
        return done.stdout

    def read(path):
        return (ROOT / path).read_text()

    if f'"{CODE}"' not in read('workspace.blood'):
        sys.exit(f'{CODE} is not in workspace.blood, so nothing compiles it')
    signatures = call('map', '--sig', 'simpulse.*')
    library = Library(signatures, call('show', *(f'simpulse.{name}' for name in Library.type_names(signatures))))
    sources = [path.read_text() for path in sorted((ROOT / CODE).glob('*.blood'))]
    own = set(re.findall(r'\b(?:struct|enum) (\w+)', '\n'.join(sources))) | variants_in('\n'.join(sources))
    # Several pages show what the same program prints.
    output = functools.cache(lambda entry: call('run', entry))
    problems = []
    for page, required in REQUIRED.items():
        text = read(page)
        problems += missing_markers(page, text, required)
        problems += embed_problems(page, text, read, output)
    table = read(TABLE)
    problems += name_problems(TABLE, table, library, own)
    problems += compiled_problems(TABLE, table, sources)
    for path in sorted((ROOT / SRC).glob('*.blood')):
        if not path.name.endswith('_tests.blood'):
            problems += doc_problems(f'{SRC}/{path.name}', path.read_text(), sources)
    for path in [*sorted((ROOT / 'examples').glob('*/*.blood')), *sorted((ROOT / CODE).glob('*.blood'))]:
        problems += ending_problems(path.relative_to(ROOT), path.read_text())
    problems += starter_problems(STARTER, read(STARTER), read(f'{CODE}/main.blood'))
    problems += install_problems(README, read(README), blood)
    version = re.search(r'^\s*version: "([^"]+)"', read('package.blood'), re.M)[1]
    toolchain = re.search(r'toolchain: "([\d.]+)"', read('workspace.blood'))[1]
    problems += version_problems(version, toolchain, {page: read(page) for page in [*VERSIONED, MAINTAINING]})
    if problems:
        sys.exit('\n'.join(problems))
    count = sum(len(spans(part)) for _, kind, part in parse(table) if kind == 'simpulse')
    print(f'ok: the marked blocks of {", ".join(REQUIRED)}, the examples in the doc comments, and {count} pieces of code in the table; the install command works, and the versions agree')


if __name__ == '__main__':
    main()
