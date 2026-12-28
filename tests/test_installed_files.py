import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from skilldesk import installed_files


class InstalledFilesTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        self.folder = self.base / 'skill'
        self.folder.mkdir()
        self.entry = {'folder': str(self.folder)}
        self.instructions = self.folder / 'SKILL.md'
        self.instructions.write_bytes(b'\xef\xbb\xbfRead me.\r\n')

    def test_preview_instructions_and_nested_document_without_writing(self):
        support = self.folder / 'references' / 'more' / 'guide.md'
        support.parent.mkdir(parents=True)
        support.write_text('Résumé <b>example</b>', encoding='utf-8')
        result = installed_files.preview(self.entry)
        name = 'references/more/guide.md'
        self.assertEqual(result, dict(path='SKILL.md', files=['SKILL.md', name],
                                      text='Read me.\r\n', message='', partial=False))
        self.assertEqual(installed_files.preview(self.entry, name)['text'], 'Résumé <b>example</b>')
        self.assertEqual(self.instructions.read_bytes(), b'\xef\xbb\xbfRead me.\r\n')

    def test_rejects_invalid_unlisted_and_private_paths(self):
        for name in ('', '../SKILL.md', '/SKILL.md', 'a/../SKILL.md', './SKILL.md',
                     'C:/private', 'a\\b', 'SKILL.md:secret', [], 1, True):
            with self.subTest(name=name), self.assertRaises(ValueError):
                installed_files.preview(self.entry, name)
        for name in ('.git/config', '.env.local', 'agents/auth.json'):
            path = self.folder / name
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(b'private')
            result = installed_files.preview(self.entry, name)
            self.assertEqual(result['files'], ['SKILL.md'])
            self.assertFalse(result['text'])
            self.assertTrue(result['partial'])
            self.assertTrue(result['message'])

    def test_linked_root_works_and_links_inside_are_not_followed(self):
        alias = self.base / 'alias'
        alias.symlink_to(self.folder, target_is_directory=True)
        elsewhere = self.base / 'elsewhere'
        elsewhere.mkdir()
        private = elsewhere / 'outside.txt'
        private.write_bytes(b'private')
        (self.folder / 'linked.txt').symlink_to(private)
        (self.folder / 'docs').symlink_to(elsewhere, target_is_directory=True)
        (self.folder / 'loop').symlink_to(self.folder, target_is_directory=True)
        entry = {'folder': str(alias)}
        result = installed_files.preview(entry)
        self.assertEqual(result['files'], ['SKILL.md'])
        self.assertEqual(result['text'], 'Read me.\r\n')
        self.assertTrue(result['partial'])
        for name in ('linked.txt', 'docs/outside.txt'):
            self.assertFalse(installed_files.preview(entry, name)['text'])
        self.instructions.unlink()
        self.instructions.symlink_to(private)
        self.assertFalse(installed_files.preview(entry)['text'])

    def test_missing_unreadable_and_replaced_files(self):
        missing = installed_files.preview({'folder': str(self.base / 'gone')})
        self.assertEqual(missing['files'], [])
        self.assertTrue(missing['message'])
        with patch('skilldesk.installed_files.os.open', side_effect=PermissionError):
            self.assertIn('could not be read', installed_files.preview(self.entry)['message'])
        elsewhere = self.base / 'outside.txt'
        elsewhere.write_bytes(b'private')
        original_open = os.open
        with patch('skilldesk.installed_files.os.open', side_effect=lambda _, flags: original_open(elsewhere, flags)):
            result = installed_files.preview(self.entry)
        self.assertFalse(result['text'])
        self.assertTrue(result['message'])

    def test_only_bounded_utf8_text_is_previewed(self):
        doc = self.folder / 'example'
        for data, note in ((b'x' * 200001, '200 KB'), (b'x\x00', 'binary'), (b'\xff', 'UTF-8')):
            with self.subTest(note=note):
                doc.write_bytes(data)
                result = installed_files.preview(self.entry, 'example')
                self.assertIn('example', result['files'])
                self.assertFalse(result['text'])
                self.assertIn(note, result['message'])
        doc.write_bytes(b'x' * 200000)
        self.assertEqual(len(installed_files.preview(self.entry, 'example')['text']), 200000)

    def test_file_and_directory_budgets_keep_instructions(self):
        for n in range(5):
            (self.folder / str(n)).write_bytes(b'support')
        for limit in ('MAX_ENTRIES', 'MAX_FILES'):
            with self.subTest(limit=limit), patch.object(installed_files, limit, 2):
                result = installed_files.preview(self.entry)
                self.assertTrue(result['partial'])
                self.assertTrue(result['message'])
                self.assertEqual(result['files'][0], 'SKILL.md')
                self.assertLessEqual(len(result['files']), 3 if limit == 'MAX_ENTRIES' else 2)
                self.assertEqual(result['text'], 'Read me.\r\n')
