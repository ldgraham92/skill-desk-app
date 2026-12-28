"""Offline Claude exports, synthesized in memory and reviewed in temporary libraries."""
import base64
import io
from pathlib import Path
import stat
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'src'))
from skilldesk.claude_exports import claude_package
from skilldesk.management import Manager
from skilldesk.skill_packages import export_package, import_package


def markdown(name, body='Check the example.'):
    return f'---\nname: {name}\ndescription: Synthetic example.\n---\n{body}\n'.encode()


def picked(name, data):
    return dict(name=name, data=base64.b64encode(data).decode('ascii'))


def archive(members, name='my-download.zip'):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, 'w', compression=zipfile.ZIP_DEFLATED) as z:
        for member, content in members:
            if isinstance(member, str) and ('\\' in member or '\0' in member):
                # Preserve the malformed on-disk spelling across host OSes.
                info = zipfile.ZipInfo()
                info.filename = member
                member = info
            z.writestr(member, content)
    return picked(name, stream.getvalue())


class ClaudeExportTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        self.target = self.base/'project/.claude/skills'
        self.manager = Manager(self.base/'library', None, self.base/'state')
        self.addCleanup(self.manager.temporary.cleanup)

    def review(self, files):
        result = import_package(self.manager, claude_package(files), self.target, [self.target])
        self.assertFalse(self.target.exists())
        self.assertFalse(self.manager.root.exists())
        self.assertTrue(result['package'])
        self.assertEqual(result['destination'], str(self.target))
        self.assertTrue(all(row['harnesses'] == ['claude'] for row in result['candidates']))
        return result

    def test_six_markdown_files_or_six_zips_can_reuse_the_same_download_name(self):
        names = [f'check-{i}' for i in range(6)]
        for batch in ([picked('SKILL.md', markdown(name)) for name in names],
                      [archive([('SKILL.md', markdown(name))]) for name in names]):
            result = self.review(batch)
            self.assertEqual([row['name'] for row in result['candidates']], names)
            self.manager.discard(result)

    def test_wrapped_batch_and_nested_examples_preserve_bytes_in_one_skill(self):
        text = b'\xef\xbb\xbf' + markdown('first', 'Read [guide](refs/guide.md).').replace(b'\n', b'\r\n')
        support = {'SKILL.md': text, 'refs/guide.md': 'Café'.encode(), 'assets/icon.bin': b'\x00\xff',
                   'examples/inner/SKILL.md': markdown('inner')}
        members = [('downloads/', b''), ('downloads/first/', b'')]
        members += [('downloads/first/'+name, data) for name, data in support.items()]
        members.append(('downloads/second/SKILL.md', markdown('second')))
        result = self.review([archive(members, 'two.skill'), picked('Other.MD', markdown('third'))])
        self.assertEqual([x['name'] for x in result['candidates']], ['first', 'second', 'third'])
        self.assertEqual(set(result['candidates'][0]['files']), set(support))
        self.manager.install(dict(draft=result['draft'], candidate='0'))
        for name, content in support.items():
            self.assertEqual((self.target/'first'/name).read_bytes(), content)
        self.assertFalse((self.target/'inner').exists())
        self.assertFalse((self.target/'second').exists())

    def test_review_uses_the_normal_conflict_rules(self):
        original = self.target/'first/SKILL.md'
        original.parent.mkdir(parents=True)
        original.write_bytes(markdown('first', 'Keep me.'))
        package = claude_package([archive([('wrapped/SKILL.md', markdown('first'))])])
        review = import_package(self.manager, package, self.target, [self.target])
        self.assertTrue(review['candidates'][0]['conflict'])
        self.assertEqual(original.read_bytes(), markdown('first', 'Keep me.'))

    def test_invalid_mixed_selections_never_stage_partial_results(self):
        valid = picked('first.md', markdown('first'))
        for other in [picked('second.md', b'invalid'), picked('second.md', markdown('first')),
                      picked('second.md', markdown('second', 'See [ref](missing.md).')),
                      picked('other.skill', b'not a zip'), picked('other.zip', b''),
                      archive([('empty.txt', b'')]), archive([('a/SKILL.md', markdown('second')),
                                                              ('outside.txt', b'outside')]),
                      archive([('a/SKILL.md', markdown('second')), ('b/c/SKILL.md', markdown('third'))])]:
            with self.subTest(name=other['name']), self.assertRaises(ValueError):
                self.review([valid, other])
        self.assertFalse(self.manager.drafts)

    def test_rejects_malformed_inputs_and_unsafe_basename_or_install_name(self):
        skill = markdown('first')
        for files in [None, {}, [], [None], [{}], [dict(name='first.md', data=123)],
                      [dict(name='one.zip', data='??')], [picked('nested/name.md', skill)],
                      [picked('C:\\Users\\one.md', skill)], [picked('file.txt', skill)],
                      [picked('CON.md', skill)], [picked('skill.md', markdown('aux'))]]:
            with self.subTest(files=files), self.assertRaises(ValueError):
                claude_package(files)

    def test_rejects_unsafe_wrappers_credentials_and_ambiguous_paths(self):
        for path in ['../out', 'a/../out', '/absolute', 'C:/outside', 'a\\file', 'name:stream',
                     'LPT1.txt', 'COM¹.md', 'NUL .md', 'CONOUT$', '.git/config', 'src/.GiT/objects/a',
                     'creds/.ENV.test', 'auth.json', '.ssh/id_rsa', '.npmrc', 'tmp/private.pem',
                     'assets', 'ASSETS/icon.bin', 'assets/ICON.BIN', 'other/notes.']:
            with self.subTest(path=path), self.assertRaises(ValueError):
                claude_package([archive([('SKILL.md', markdown('first')), ('assets/icon.bin', b'a'),
                                         (path, b'b')])])
        for wrapper in ['.git', '.env', '.aws', 'NUL']:
            with self.subTest(wrapper=wrapper), self.assertRaises(ValueError):
                claude_package([archive([(wrapper+'/SKILL.md', markdown('first'))])])
        for first, second in [('é.txt', 'e\u0301.txt'), ('Docs/a', 'docs/b'), ('a/b', 'a')]:
            with self.subTest(first=first), self.assertRaises(ValueError):
                claude_package([archive([('SKILL.md', markdown('first')), (first, b'a'), (second, b'b')])])

    def test_rejects_duplicate_names_and_truncated_member_names(self):
        with self.assertWarnsRegex(UserWarning, 'Duplicate name'):
            duplicate = archive([('SKILL.md', markdown('first')), ('SKILL.md', markdown('second'))])
        with self.assertRaises(ValueError):
            claude_package([duplicate])
        for bad in ['\0secret', 'notes\0.txt']:
            with self.subTest(path=bad), self.assertRaises(ValueError):
                claude_package([archive([('SKILL.md', markdown('first')), (bad, b'secret')])])

    def test_rejects_links_special_files_and_disguised_directory_contents(self):
        for mode in [stat.S_IFLNK << 16, stat.S_IFIFO << 16, stat.S_IFDIR << 16,
                     stat.FILE_ATTRIBUTE_REPARSE_POINT]:
            info = zipfile.ZipInfo('support')
            info.external_attr = mode
            with self.subTest(mode=mode), self.assertRaises(ValueError):
                claude_package([archive([('SKILL.md', markdown('first')), (info, b'data')])])
        with self.assertRaises(ValueError):
            claude_package([archive([('SKILL.md', markdown('first')), ('refs/', b'hidden data')])])

    def test_skilldesk_packages_require_the_manifest_aware_importer(self):
        skill = self.base/'source'
        skill.mkdir()
        (skill/'SKILL.md').write_bytes(markdown('first'))
        native = export_package([dict(folder=skill)])
        with zipfile.ZipFile(io.BytesIO(base64.b64decode(native['data']))) as z:
            manifest = z.read('manifest.json')
        for upload in [dict(name='renamed.skill', data=native['data']),
                       archive([('SKILL.md', markdown('first'))], 'download.skilldesk.zip'),
                       archive([('manifest.json', manifest), ('skills/0/SKILL.md', markdown('changed'))]),
                       archive([('manifest.json', b'invalid'), ('SKILL.md', markdown('first'))]),
                       archive([('skills/0/SKILL.md', markdown('first'))])]:
            with self.subTest(name=upload['name']), self.assertRaisesRegex(ValueError, 'Skill-Desk'):
                claude_package([upload])

    def test_selection_and_expansion_limits_apply_to_the_whole_batch(self):
        members = [(f's-{i}/SKILL.md', markdown(f's-{i}')) for i in range(31)]
        for batch in [[picked(name.split('/')[0]+'.md', data) for name, data in members],
                      [archive(members)], [archive(members[:30]), picked('last.md', markdown('last'))]]:
            with self.assertRaises(ValueError):
                claude_package(batch)
        self.assertEqual(len(claude_package([archive(members[:30])])['manifest']['skills']), 30)
        large = [archive([('SKILL.md', markdown(name)), ('payload.bin', bytes(1200))])
                 for name in ('one', 'two')]
        with patch('skilldesk.claude_exports.MAX_BYTES', 2000):
            self.assertTrue(claude_package(large[:1]))
            with self.assertRaises(ValueError):
                claude_package(large)
        with patch('skilldesk.claude_exports.MAX_FILE_BYTES', 500), self.assertRaises(ValueError):
            claude_package(large[:1])
        with patch('skilldesk.claude_exports.MAX_FILES', 3), self.assertRaises(ValueError):
            claude_package(large)
        with patch('skilldesk.claude_exports.MAX_BYTES', 100), self.assertRaises(ValueError):
            claude_package([picked('one.md', markdown('one')), picked('two.md', markdown('two'))])
