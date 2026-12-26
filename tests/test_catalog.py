from pathlib import Path
import tempfile
import unittest
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'src'))
from skilldesk.skill_desk import Catalog, scan


class CatalogTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name)
        self.root = self.base/'skills'
        self.skill = self.root/'sample'
        self.skill.mkdir(parents=True)
        self.file = self.skill/'SKILL.md'
        self.file.write_bytes(b'---\nname: sample\ndescription: Useful\n---\nHello')
        self.catalog = Catalog(self.root, self.base/'cache')

    def test_author_budget_does_not_hide_skills(self):
        for name, data in [('huge.md', b'x'*200001), ('invalid.json', b'\xff'),
                           ('agents/openai.yaml', b'\xfe'), ('extra.txt', b'"'*200000)]:
            with self.subTest(name=name):
                path = self.skill/name
                path.parent.mkdir(exist_ok=True)
                path.write_bytes(data)
                rows, errors = scan(self.root)
                self.assertEqual(len(rows), 1, errors)
                self.assertEqual(list(rows[0]['docs']), ['SKILL.md'])
                path.write_bytes(data+b'y')
                self.assertNotEqual(scan(self.root)[0][0]['digest'], rows[0]['digest'])
                self.catalog.refresh(False)
                self.assertIn(name, ' '.join(self.catalog.rows[0]['notice']))
