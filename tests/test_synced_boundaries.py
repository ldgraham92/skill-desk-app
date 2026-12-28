"""Reviewed operations must leave Claude's managed sync tree intact."""
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from skilldesk.experience import tree_digest
from skilldesk.management import Manager
from skilldesk.projects import Projects, project_destination
from skilldesk.workbench_api import Workbench


class SyncedBoundariesTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name)
        self.root = self.base / 'library'
        self.root.mkdir()
        self.claude = self.base / '.claude' / 'skills'
        self.synced = self.claude / 'synced'
        self.group = self.synced / 'account'
        self.skill = self.make_skill(self.group, 'example')
        self.before = tree_digest(self.synced)
        self.manager = Manager(self.root, None, self.base / 'state')
        self.addCleanup(self.manager.temporary.cleanup)
        self.projects = Projects(self.manager.state)
        self.workbench = Workbench(self.manager, None, self.projects, None)
        self.backup = self.workbench.backup

    def make_skill(self, root, name):
        folder = root / name
        folder.mkdir(parents=True)
        (folder / 'SKILL.md').write_text(
            f'---\nname: {name}\ndescription: Synthetic example for backup.\n---\nInstructions.\n'
        )
        (folder / 'SKILL.md').chmod(0o644)
        return folder

    def test_backup_of_synced_skill_can_only_restore_elsewhere(self):
        data = self.backup.export([dict(name='example', folder=self.skill)])
        roots = {self.root, self.group}
        review = self.backup.preview(data, roots)
        self.assertTrue(review['objects'][0]['needsDestination'])
        for root in (self.group, self.root):
            selection = dict(id=review['id'], index=0, library=review['libraries'].index(str(root)))
            if root == self.group:
                with self.assertRaisesRegex(ValueError, 'read-only'):
                    self.backup.map_destination(selection, roots)
            else:
                self.backup.map_destination(selection, roots)
        result = self.backup.restore(dict(id=review['id'], selections=[dict(index=0)]), roots)
        self.assertEqual(result['results'][0]['status'], 'restored')
        self.assertEqual(tree_digest(self.root/'example'), tree_digest(self.skill))
        self.assertEqual(tree_digest(self.synced), self.before)

    def test_backup_mapping_cannot_displace_the_entire_sync_directory(self):
        source = self.make_skill(self.base / 'other', 'synced')
        data = self.backup.export([dict(name='synced', folder=source)])
        roots = {self.claude}
        review = self.backup.preview(data, roots)
        with self.assertRaisesRegex(ValueError, 'read-only'):
            self.backup.map_destination(dict(id=review['id'], index=0, library=0), roots)
        self.assertEqual(tree_digest(self.synced), self.before)
        ordinary = self.backup.preview(data, {self.root})
        self.backup.map_destination(dict(id=ordinary['id'], index=0, library=0), {self.root})
        result = self.backup.restore(dict(id=ordinary['id'], selections=[dict(index=0)]), {self.root})
        self.assertEqual(result['results'][0]['status'], 'restored')
        self.assertEqual(tree_digest(self.root/'synced'), tree_digest(source))

    def test_restore_rechecks_the_destination_after_preview(self):
        config = self.base / 'custom'
        root = config / 'skills' / 'synced' / 'group'
        source = self.make_skill(root, 'example')
        data = self.backup.export([dict(name='example', folder=source)])
        review = self.backup.preview(data, {root})
        self.assertFalse(review['objects'][0].get('needsDestination'))
        with patch.dict(os.environ, CLAUDE_CONFIG_DIR=str(config)):
            result = self.backup.restore(dict(id=review['id'], selections=[dict(index=0, replace=True)]), {root})
        row = result['results'][0]
        self.assertEqual(row['status'], 'failed')
        self.assertIn('read-only', row['message'])
        self.assertFalse(self.manager.transactions.records())

    def test_project_registration_inside_a_synced_copy_is_rejected(self):
        (self.skill / '.git').mkdir()
        with self.assertRaisesRegex(ValueError, 'read-only'):
            project_destination(self.skill, 'codex')
        with self.assertRaisesRegex(ValueError, 'read-only'):
            self.projects.add(dict(path=str(self.skill)))
        project = self.base / 'synced' / 'ordinary'
        (project / '.git').mkdir(parents=True)
        self.assertEqual(project_destination(project, 'claude'), project/'.claude/skills')

    @unittest.skipIf(os.name == 'nt', 'Directory relocation is disabled on Windows.')
    def test_relocation_rejects_a_synced_destination_and_a_library_containing_synced_skills(self):
        for source, target in ((self.root, self.group/'new'), (self.claude, self.base/'moved')):
            self.manager.root = source
            with self.subTest(source=source), self.assertRaisesRegex(ValueError, 'read-only'):
                self.workbench.handle(dict(op='relocate-preview', path=str(target)))
            self.assertFalse(target.exists())
        self.assertEqual(tree_digest(self.synced), self.before)

    @unittest.skipIf(os.name == 'nt', 'Directory relocation is disabled on Windows.')
    def test_relocation_rechecks_a_newly_protected_target_before_copying(self):
        config = self.base / 'custom'
        target = config / 'skills' / 'synced' / 'account' / 'new'
        preview = self.workbench.handle(dict(op='relocate-preview', path=str(target)))
        with patch.dict(os.environ, CLAUDE_CONFIG_DIR=str(config)):
            with self.assertRaisesRegex(ValueError, 'read-only'):
                self.workbench.handle(dict(op='relocate', id=preview['id']))
        self.assertFalse(config.exists())
        self.assertFalse(self.root.is_symlink())
