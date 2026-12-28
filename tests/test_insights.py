"""Inbox and kit reads stay scoped to the registered catalog."""
import json
from unittest.mock import patch

from test_http import HttpFixture


class InsightTests(HttpFixture):
    def test_inbox_scans_registered_folders_once_without_upstream_access(self):
        root = self.home / '.claude' / 'skills'
        self.catalog.roots.append(root)
        document = b'---\nname: example\ndescription: Check local references.\n---\n[Missing](lost.md)'
        for base in (root, self.root, self.home / 'unregistered'):
            folder = base / 'example'
            folder.mkdir(parents=True)
            (folder / 'SKILL.md').write_bytes(document)
        self.catalog.refresh(False)
        query = dict(op='insight-health', path=str(self.home / 'unregistered'))
        with patch.object(self.manager.upstream, 'check') as check:
            status, payload = self.request('/api/workbench', query)
            self.assertEqual(status, 200, payload)
            check.assert_not_called()
        report = json.loads(payload)
        self.assertEqual(report['checked'], 2)
        self.assertFalse(report['partial'])
        self.assertEqual({row['location'] for row in report['issues'] if 'lost.md' in row['message']},
                         {str(base / 'example') for base in (root, self.root)})
        self.assertEqual((root / 'example' / 'SKILL.md').read_bytes(), document)

    def test_kit_origin_contains_only_repository_revision_and_relative_folder(self):
        expected = dict(repo='https://github.com/fixture/skills', commit='abcde', path='lib/example')
        folder = self.root / 'example'
        folder.mkdir()
        (folder / 'SKILL.md').write_bytes(b'---\nname: example\ndescription: Test\n---\nCheck')
        self.manager.registry[str(folder)] = dict(upstream=dict(expected, ref='private-branch', ignored=123))
        self.catalog.refresh(False)
        status, payload = self.request('/api/manage')
        self.assertEqual(status, 200)
        row, = json.loads(payload)['installed']
        self.assertEqual(row['upstream'], expected)
