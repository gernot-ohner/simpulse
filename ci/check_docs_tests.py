"""Tests of ci/check_docs.py. Each check has to notice a planted fault. Needs no Blood."""
import unittest

import check_docs as docs

CODE = 'namespace shop\n\nfn f(mut sim: simpulse.Sim, pid: u64) {\n    sim.hold(pid, d) // sim.only_in_a_comment()\n    match w { .Held { .. } => {} }\n}\n'

MAP = '''sim.blood:
  impl Eq for simpulse.Wake
  pub enum simpulse.Wake
  pub enum simpulse.Priority
  pub linear struct simpulse.Sim
  pub linear struct simpulse.Model<P>
  pub fn simpulse.Model.new<P: ?Discard>() -> Model<P>
  pub fn simpulse.Sim.hold(mut sim: Sim, pid: u64, delay: f64) -> Ticket
  pub fn simpulse.replicate(count: u64, one: |u64| -> f64 fails E) -> Replications fails E
'''

SHOW = '''// simpulse.Wake  sim.blood
1 | namespace simpulse;
2 | /// Why.
3 | pub enum Wake {
4 |     /// Spawned.
5 |     Start,
6 |     Held { ticket: Ticket },
7 | }

// simpulse.Model  model.blood
1 | namespace simpulse;
2 | pub linear struct Model<P> {
3 |     pub sim: Sim,
4 |     priv procs: Vec<Option<P>>,
5 | }

// simpulse.Priority  calendar.blood
1 | namespace simpulse;
2 | pub enum Priority { Urgent, Normal }
'''


def page(simpulse='`sim.hold(pid, d)`', notes='Wakes with `Wake.Held`'):
    return f'# T\n\n| SimPy | simpulse | Notes |\n| --- | --- | --- |\n| `a \\| b.nonsense()` | {simpulse} | {notes} |\n'


STEP = '''        match move a {
            .Served { unit } => {
                sim.release(move unit)
                sim.end(pid, 0.0)
                Actor.Gone
            }
            .Waiting => {
                if late {
                    sim.end(pid, 0.0)
                    return Actor.Gone
                }
                Actor.Waiting
            }
            .Gone => Actor.Gone
        }
'''


class Endings(unittest.TestCase):
    def test_every_process_ends(self):
        self.assertEqual(docs.ending_problems('a.blood', STEP), [])

    def test_a_forgotten_end(self):
        for indent, line in ((16, 4), (20, 9)):
            [problem] = docs.ending_problems('a.blood', STEP.replace('\n' + ' ' * indent + 'sim.end(pid, 0.0)', '', 1))
            self.assertTrue(problem.startswith(f'a.blood:{line}: '), problem)
        self.assertEqual(len(docs.ending_problems('a.blood', STEP.replace('if late {', 'if late { return Actor.Gone }\nif late {'))), 1)


class Embeds(unittest.TestCase):
    files = {'docs/code/main.blood': CODE}

    def problems(self, text, output='42\n'):
        return docs.embed_problems('README.md', text, self.files.__getitem__, lambda entry: output)

    def test_equal(self):
        self.assertEqual(self.problems(f'x\n\n<!-- code: docs/code/main.blood -->\n```blood\n{CODE}```\n'), [])

    def test_changed_block(self):
        [problem] = self.problems(f'<!-- code: docs/code/main.blood -->\n```blood\n{CODE.replace("hold", "wait")}```\n')
        self.assertIn('docs/code/main.blood', problem)
        self.assertIn('sim.wait', problem)

    def test_another_namespace_has_to_be_named(self):
        block = CODE.replace('namespace shop', 'namespace app')
        self.assertEqual(self.problems(f'<!-- code: docs/code/main.blood as app -->\n```blood\n{block}```\n'), [])
        self.assertEqual(len(self.problems(f'<!-- code: docs/code/main.blood -->\n```blood\n{block}```\n')), 1)

    def test_part_of_a_file(self):
        self.assertEqual(self.problems('<!-- part of: docs/code/main.blood -->\n```blood\nmatch w { .Held { .. } => {} }\n```\n'), [])
        self.assertEqual(len(self.problems('<!-- part of: docs/code/main.blood -->\n```blood\nmatch w { .Met { .. } => {} }\n```\n')), 1)

    def test_output(self):
        self.assertEqual(self.problems('<!-- output of: shop.main -->\n```\n42\n```\n'), [])
        self.assertEqual(len(self.problems('<!-- output of: shop.main -->\n```\n43\n```\n')), 1)

    def test_part_of_an_output(self):
        self.assertEqual(self.problems('<!-- part of output of: shop.main -->\n```\n42\n```\n', '41\n42\n43\n'), [])
        self.assertEqual(len(self.problems('<!-- part of output of: shop.main -->\n```\n41\n43\n```\n', '41\n42\n43\n')), 1)

    def test_a_marker_without_a_block_is_a_problem(self):
        self.assertEqual(len(self.problems('<!-- code: docs/code/main.blood -->\n\ntext\n')), 1)
        self.assertEqual(len(self.problems('<!-- kode: docs/code/main.blood -->\n```\n```\n')), 1)

    def test_the_markers_cannot_be_dropped(self):
        self.assertEqual(docs.missing_markers('README.md', '<!-- code: a -->', ['code: a']), [])
        self.assertEqual(len(docs.missing_markers('README.md', 'text', ['code: a'])), 1)


class Install(unittest.TestCase):
    def test_the_flags_of_the_command(self):
        text = 'x\n```sh\nblood new shop\nblood pkg add github:a/simpulse@v0.1.0 --caps Scheduler\n```\n'
        self.assertEqual(docs.install_flags(text), ['--caps', 'Scheduler'])
        self.assertEqual(docs.install_flags(text.replace(' --caps Scheduler', '')), [])

    def test_a_page_without_the_command(self):
        self.assertIsNone(docs.install_flags('text'))


class Versions(unittest.TestCase):
    PAGES = {
        'README.md': 'simpulse is at version 0.2.0, so names can change.\nYou need Blood 0.0.29. In a new package:\nblood pkg add github:a/simpulse@v0.2.0 --caps Scheduler\n',
        'SECURITY.md': 'Blood is pre-alpha and simpulse is at version 0.2.0; only the newest commit counts.',
        'docs/porting-from-simpy.md': 'simpulse is at version 0.2.0 and Blood is pre-alpha (0.0.29).',
        'docs/simpy-to-simpulse.md': 'A lookup. simpulse is at version 0.2.0.',
        'docs/maintaining.md': 'Tag it: `git tag v0.2.0 && git push origin v0.2.0`.',
    }

    def problems(self, page=None, old='', new='', version='0.2.0', toolchain='0.0.29'):
        pages = {name: text.replace(old, new) if name == page else text for name, text in self.PAGES.items()}
        return docs.version_problems(version, toolchain, pages)

    def test_versions_that_agree(self):
        self.assertEqual(self.problems(), [])

    def test_a_page_left_at_the_old_version(self):
        for page in docs.VERSIONED:
            self.assertEqual(len(self.problems(page, 'at version 0.2.0', 'at version 0.1.0')), 1, page)

    def test_a_page_that_has_lost_its_sentence(self):
        self.assertEqual(len(self.problems('SECURITY.md', 'simpulse is at version 0.2.0', 'simpulse is new')), 1)

    def test_an_install_command_for_another_tag(self):
        self.assertEqual(len(self.problems('README.md', '@v0.2.0', '@v0.1.0')), 1)

    def test_a_tag_command_for_another_version(self):
        self.assertEqual(len(self.problems('docs/maintaining.md', 'git tag v0.2.0', 'git tag v0.1.0')), 1)
        self.assertEqual(len(self.problems('docs/maintaining.md', 'origin v0.2.0', 'origin v0.2.0.1')), 1)
        self.assertEqual(len(self.problems('docs/maintaining.md', 'Tag it:', 'Not `git tag v0.1.0 && git push origin v0.1.0`, but')), 1)

    def test_a_version_with_more_behind_it(self):
        self.assertEqual(len(self.problems('README.md', 'at version 0.2.0', 'at version 0.2.0-rc1')), 1)
        self.assertEqual(len(self.problems('README.md', '@v0.2.0', '@v0.2.0-rc1')), 1)
        self.assertEqual(len(self.problems('README.md', '@v0.2.0', '@v0.2.0.1')), 1)
        self.assertEqual(len(self.problems(version='0.2')), 6)

    def test_a_release_candidate_everywhere(self):
        pages = {name: text.replace('0.2.0', '0.2.0-rc1') for name, text in self.PAGES.items()}
        self.assertEqual(docs.version_problems('0.2.0-rc1', '0.0.29', pages), [])

    def test_another_package_is_not_the_install_command(self):
        self.assertEqual(self.problems('README.md', 'In a new package:', 'blood pkg add github:b/other@v9.0.0\n'), [])

    def test_another_blood_version_than_the_pin(self):
        self.assertEqual(len(self.problems(toolchain='0.0.30')), 1)

    def test_a_new_version_of_the_package_alone(self):
        self.assertEqual(len(self.problems(version='0.3.0')), 6)


class Names(unittest.TestCase):
    library = docs.Library(MAP, SHOW)

    def problems(self, text):
        return docs.name_problems('t.md', text, self.library)

    def test_right_names(self):
        self.assertEqual(self.problems(page()), [])
        self.assertEqual(self.problems(page('`simpulse.Model.new<Guest>()`', '`m.sim.hold`, `simpulse.replicate`, `simpulse.Wake`, `f(.Normal)`')), [])

    def test_wrong_names(self):
        for wrong in ['`sim.wait_for(pid)`', '`simpulse.Model.make<Guest>()`', '`simpulse.repeat(20)`', '`m.procs`', '`.Holding { .. }`', '`simpulse.Wake.Holding`', '`m.sim.holds`']:
            self.assertEqual(len(self.problems(page(simpulse=wrong))), 1, wrong)
            self.assertEqual(len(self.problems(page(notes='see ' + wrong))), 1, wrong)
        self.assertEqual(len(self.problems(page(notes='`Wake.Holding`'))), 1)

    def test_names_in_blocks_and_prose(self):
        self.assertEqual(len(self.problems('Call `sim.nap(d)`.\n')), 1)
        self.assertEqual(len(self.problems('```blood\nsim.nap(d)\n```\n')), 1)
        self.assertEqual(self.problems('```python\nsim.nap(d)\n```\n'), [])

    def test_the_simpy_column_is_not_looked_at(self):
        self.assertEqual(self.problems(page().replace('a \\| b.nonsense()', 'sim.nonsense()')), [])

    def test_an_empty_library_is_a_problem(self):
        with self.assertRaises(SystemExit):
            docs.Library('', '')


class Compiled(unittest.TestCase):
    def problems(self, text):
        return docs.compiled_problems('t.md', text, [CODE])

    def test_code_that_is_compiled(self):
        self.assertEqual(self.problems(page('`sim.hold(pid, d)`, `.Held { .. }`')), [])

    def test_code_that_is_not(self):
        for wrong in ['`sim.hold(d, pid)`', '`sim.hol`', '`sim.only_in_a_comment()`']:
            self.assertEqual(len(self.problems(page(simpulse=wrong))), 1, wrong)

    def test_a_page_without_a_table_is_a_problem(self):
        self.assertEqual(len(self.problems('no table\n')), 1)

    def test_an_or_in_a_cell(self):
        self.assertEqual(docs.cells('| `a \\| b` | c |'), ['`a | b`', 'c'])


class DocComments(unittest.TestCase):
    code = '    sim.hold(pid, d)\n    match w { .Held { .. } => {} }\n'
    source = '''/// Holds. Like this:
///
///     sim.hold(pid, d)
///
///     match w { .Held { .. } => {} }
/// And no more.
pub fn hold() {}

    /// A member, with an example of its own:
    ///
    ///     sim.hold(pid, d)
    pub x: u64
'''

    def test_the_examples_of_a_source(self):
        self.assertEqual(
            docs.doc_examples(self.source),
            [(3, ['sim.hold(pid, d)', '', 'match w { .Held { .. } => {} }']), (11, ['sim.hold(pid, d)'])],
        )

    def test_an_example_that_is_compiled(self):
        self.assertEqual(docs.doc_problems('sim.blood', self.source, [self.code]), [])

    def test_an_example_that_is_not(self):
        [problem] = docs.doc_problems('sim.blood', self.source.replace('.Held', '.Hold'), [self.code])
        self.assertIn('sim.blood:5', problem)
        self.assertIn('.Hold', problem)

    def test_text_that_is_not_code(self):
        self.assertEqual(docs.doc_problems('t.blood', f'///     {docs.NOT_CODE[0]}\n', [CODE]), [])

    def test_the_starter_models_agree(self):
        comment = ''.join(f'///     {line}'.rstrip() + '\n' for line in CODE.rstrip('\n').split('\n'))
        self.assertEqual(docs.starter_problems('model.blood', f'/// Start here.\n///\n{comment}pub struct M {{}}\n', CODE), [])
        [problem] = docs.starter_problems('model.blood', f'/// Start here.\n///\n{comment.replace("hold", "wait")}pub struct M {{}}\n', CODE)
        self.assertIn('sim.wait', problem)
        self.assertEqual(len(docs.starter_problems('model.blood', '/// No example.\n', CODE)), 1)


if __name__ == '__main__':
    unittest.main()
