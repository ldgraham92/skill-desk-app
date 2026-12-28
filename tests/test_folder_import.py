import base64
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'src'))
from skilldesk.folder_import import folder_package
from skilldesk.management import Manager
from skilldesk.skill_packages import import_package


def part(name, content=b''):
    return {'path': name, 'data': base64.b64encode(content).decode('ascii')}


INSTRUCTIONS = part('SKILL.md', b'---\nname: sample\ndescription: Test\n---\nRead [notes](refs/data.bin).')
NOTES = part('refs/data.bin', b'\xff\x00\xfe')


class FolderImportTests(unittest.TestCase):
    def test_review_before_install_preserves_nested_bytes_and_checks_conflicts(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            manager = Manager(base / 'installed', None, base / 'state')
            self.addCleanup(manager.temporary.cleanup)
            library = base / 'project' / '.claude' / 'skills'
            package = folder_package([INSTRUCTIONS, NOTES])
            draft = import_package(manager, package, library, [library])
            candidate = draft['candidates'][0]
            self.assertEqual(set(candidate['files']), {'SKILL.md', 'refs/data.bin'})
            self.assertFalse(library.exists())
            manager.install({'draft': draft['draft'], 'candidate': candidate['candidate']})
            self.assertEqual((library / 'sample' / 'refs' / 'data.bin').read_bytes(), b'\xff\x00\xfe')
            again = import_package(manager, package, library, [library])
            self.assertTrue(again['candidates'][0]['conflict'])
            self.assertFalse(manager.root.exists())

    def test_folder_rules_apply_before_preview(self):
        for extra in ('../out', '/absolute', 'C:/file', 'nested\\file', '.git/objects/data',
                      'CON.txt', 'folder/.env', 'refs/data.bin', 'REFS/DATA.BIN', 'refs'):
            with self.subTest(name=extra), self.assertRaises(ValueError):
                folder_package([INSTRUCTIONS, NOTES, part(extra)])
        for files in (None, [], [{}], [part('SKILL.md')] * 1001, [NOTES], [INSTRUCTIONS],
                      [dict(path='SKILL.md', data='?')], [part('SKILL.md', b'no metadata')],
                      [dict(path='SKILL.md', data='A' * 13_333_337)]):
            with self.assertRaises(ValueError):
                folder_package(files)
