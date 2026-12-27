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

    def test_links_only_expose_documents_inside_real_skill(self):
        private = self.base/'private'
        private.write_text('private', encoding='utf-8')
        (self.skill/'x.txt').symlink_to(private)
        (self.skill/'ok.md').symlink_to(self.file)
        linked = self.base/'linked'
        linked.mkdir()
        (linked/'sample').symlink_to(self.skill, target_is_directory=True)
        rows, errors = scan(linked)
        self.assertFalse(errors)
        self.assertEqual(set(rows[0]['docs']), {'ok.md', 'SKILL.md'})
        self.file.unlink()
        self.file.symlink_to(private)
        self.assertFalse(scan(linked)[0])

    def test_bom_round_trip_and_invalid_entry(self):
        from skilldesk.management import Manager
        raw=b'\xef\xbb\xbf'+self.file.read_bytes()
        self.file.write_bytes(raw)
        self.catalog.refresh(False)
        self.assertEqual(self.catalog.rows[0]['name'],'sample')
        manager=Manager(self.base/'installed',None,self.base/'state')
        self.addCleanup(manager.temporary.cleanup)
        draft=manager.prepare(dict(content=raw.decode()))
        manager.install(dict(draft=draft['draft'],candidate='0'))
        self.assertEqual((manager.root/'sample/SKILL.md').read_bytes(),raw)
        self.file.write_bytes(b'invalid')
        self.catalog.refresh(False)
        self.assertIn('frontmatter',self.catalog.rows[0]['error'])

    def test_prune_old_descriptions_without_losing_offline_libraries(self):
        stale=str(self.skill)+':old'
        offline=str(self.base/'offline/example')+':old'
        self.catalog.cache={stale:{},offline:{}}
        self.catalog.refresh(False)
        self.assertEqual(set(self.catalog.cache),{offline})
        self.assertEqual(Catalog(self.root,self.base/'cache').cache,{offline:{}})

    def test_default_is_metadata_without_author_calls(self):
        from unittest.mock import patch
        with patch('skilldesk.skill_desk.author',side_effect=RuntimeError('unexpected')) as provider:
            self.catalog.refresh()
            provider.assert_not_called()
        self.assertNotIn('pending',str(self.catalog.rows))
        self.assertEqual(self.catalog.rows[0]['summary'],'Useful')
