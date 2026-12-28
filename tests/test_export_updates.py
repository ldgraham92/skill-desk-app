"""Offline three-way review of re-imported Claude exports."""
from pathlib import Path
import shutil
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from skilldesk.experience import tree_digest
from skilldesk.management import Manager
from skilldesk.workbench_api import Workbench


TEXT = '---\nname: example\ndescription: Review a synthetic export.\n---\nOriginal.\n'


class ExportUpdateTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        base = Path(temp.name)
        root, state = base / 'library', base / 'state'
        root.mkdir()
        state.mkdir()
        self.manager = Manager(root, None, state)
        self.addCleanup(self.manager.temporary.cleanup)
        self.upstream = self.manager.upstream
        self.source = base / 'export'
        self.source.mkdir()
        (self.source / 'SKILL.md').write_text(TEXT)
        (self.source / 'notes.txt').write_text('Original notes')
        draft = self.manager.stage([self.source], 'Package Imported', 'Claude export')['draft']
        self.manager.drafts[draft]['upstream'] = {
            '0': {'type': 'claude-export', 'commit': tree_digest(self.source)}
        }
        self.manager.install(dict(draft=draft, candidate='0'))
        self.manager.discard(dict(draft=draft))
        self.folder = root / 'example'
        self.record = self.manager.registry[str(self.folder)]
        self.baseline = state / 'baselines' / self.record['baseline']
        checkout = patch('skilldesk.upstream.checkout', side_effect=AssertionError('Network operation'))
        self.checkout = checkout.start()
        self.addCleanup(checkout.stop)
        self.addCleanup(self.checkout.assert_not_called)

    def check(self):
        return self.upstream.check_export(self.folder, self.source)

    def test_markdown_only_update_cannot_drop_supporting_files(self):
        (self.source / 'notes.txt').unlink()
        with self.assertRaisesRegex(ValueError, 'supporting files'):
            self.upstream.check_export(self.folder, self.source, markdown_only=True)
        self.assertFalse(self.upstream.previews)
        self.assertEqual((self.folder / 'notes.txt').read_text(), 'Original notes')

    def test_review_keeps_local_edits_and_transfers_pristine_snapshot_to_draft(self):
        (self.folder / 'notes.txt').write_text('My notes')
        (self.source / 'SKILL.md').write_text(TEXT + 'Updated instructions.\n')
        (self.source / 'add.txt').write_text('New file')
        review = self.check()
        self.assertEqual(review['sourceType'], 'claude-export')
        self.assertEqual(review['previous'], tree_digest(self.baseline))
        self.assertEqual(review['commit'], tree_digest(self.source))
        self.assertTrue(review['localChanges'])
        self.assertFalse(review['upToDate'])
        self.assertFalse(review['conflicts'])
        self.assertIn('add.txt', [item['file'] for item in review['changes']])
        snapshot = self.upstream.previews[review['id']]['snapshot']
        self.source.rename(self.source.with_name('unpacked-and-removed'))
        result = self.upstream.prepare(dict(id=review['id']))
        self.assertEqual(result['updateReview'], review)
        with self.assertRaisesRegex(ValueError, 'expired'):
            self.upstream.prepare(dict(id=review['id']))
        self.upstream.discard(review['id'])
        self.assertTrue(snapshot.exists())
        key = dict(draft=result['draft'], candidate='0')
        with self.assertRaisesRegex(ValueError, 'Compare'):
            self.manager.install(key)
        comparison = self.manager.comparison(key)
        self.assertEqual((self.folder / 'SKILL.md').read_text(), TEXT)
        self.assertFalse((self.folder / 'add.txt').exists())
        self.manager.replace(dict(key, fingerprint=comparison['fingerprint']))
        self.manager.discard(key)
        self.assertFalse(snapshot.exists())
        self.assertEqual((self.folder / 'notes.txt').read_text(), 'My notes')
        self.assertEqual((self.folder / 'add.txt').read_text(), 'New file')
        record = self.upstream.provenance(self.folder)
        self.assertEqual(record['kind'], 'Package Imported')
        self.assertEqual(record['source'], 'Claude export')
        self.assertEqual(record['upstream'], {'type': 'claude-export', 'commit': review['commit']})
        self.assertTrue(record['localChanges'])
        new_base = self.manager.state / 'baselines' / record['baseline']
        self.assertEqual((new_base / 'notes.txt').read_text(), 'Original notes')
        self.assertEqual(tree_digest(new_base), review['commit'])
        shutil.copytree(new_base, self.source)
        self.assertTrue(self.check()['upToDate'])
        (self.source / 'add.txt').unlink()
        subsequent = self.check()
        self.assertEqual(subsequent['previous'], review['commit'])
        self.assertFalse(subsequent['upToDate'])
        self.assertIn('add.txt', [item['file'] for item in subsequent['changes']])

    def test_deletion_conflict_requires_explicit_resolution(self):
        (self.folder / 'notes.txt').write_text('Local notes')
        (self.source / 'notes.txt').rename(self.source / 'renamed.txt')
        review = self.check()
        self.assertEqual(review['renames'], [dict(previous='notes.txt', current='renamed.txt')])
        self.assertTrue(review['conflicts'][0]['upstreamDeleted'])
        with self.assertRaisesRegex(ValueError, 'Resolve conflict'):
            self.upstream.prepare(dict(id=review['id']))
        prepared = self.upstream.prepare(dict(id=review['id'], resolutions={'notes.txt': {'side': 'upstream'}}))
        files = prepared['candidates'][0]['files']
        self.assertIn('renamed.txt', files)
        self.assertNotIn('notes.txt', files)
        self.assertEqual((self.folder / 'notes.txt').read_text(), 'Local notes')

    def test_missing_git_leaves_text_conflict_for_manual_review(self):
        (self.folder / 'notes.txt').write_text('My notes')
        (self.source / 'notes.txt').write_text('New notes')
        with patch('skilldesk.upstream.run_process', side_effect=FileNotFoundError):
            review = self.check()
        self.assertEqual(review['conflicts'][0]['file'], 'notes.txt')
        choice = {'notes.txt': {'side': 'custom', 'content': 'Resolved'}}
        preview = self.upstream.prepare(dict(id=review['id'], resolutions=choice))
        folder = self.manager.drafts[preview['draft']]['paths']['0']
        self.assertEqual((folder / 'notes.txt').read_text(), 'Resolved')

    def test_wrong_export_untracked_or_missing_baseline_rejected(self):
        (self.source / 'SKILL.md').write_text(TEXT.replace('example', 'another'))
        with self.assertRaisesRegex(ValueError, 'name'):
            self.check()
        (self.source / 'SKILL.md').write_text(TEXT)
        self.record['upstream'] = dict(repo='https://github.com/example/repo', commit='abc', path='.')
        with self.assertRaisesRegex(ValueError, 'Claude export'):
            self.check()
        self.record.clear()
        with self.assertRaisesRegex(ValueError, 'Claude export'):
            self.check()
        self.record.update(upstream={'type': 'claude-export', 'commit': tree_digest(self.source)})
        with self.assertRaisesRegex(ValueError, 'baseline'):
            self.check()
        self.assertFalse(self.upstream.previews)

    def test_review_rechecks_snapshot_installed_copy_baseline_and_tracking(self):
        review = self.check()
        snapshot = self.upstream.previews[review['id']]['snapshot']
        for folder in (snapshot, self.folder, self.baseline):
            with self.subTest(folder=folder):
                file = folder / 'notes.txt'
                file.write_text('Late edit')
                with self.assertRaisesRegex(ValueError, 'changed'):
                    self.upstream.prepare(dict(id=review['id']))
                file.write_text('Original notes')
        self.record['upstream']['commit'] = 'changed'
        with self.assertRaisesRegex(ValueError, 'tracking changed'):
            self.upstream.prepare(dict(id=review['id']))
        self.assertFalse(self.manager.drafts)
        self.upstream.discard(review['id'])
        self.assertFalse(snapshot.exists())

    def test_invalid_baseline_does_not_report_local_edits_or_allow_review(self):
        (self.baseline / 'notes.txt').write_text('Corrupted baseline')
        provenance = self.upstream.provenance(self.folder)
        self.assertFalse(provenance['baselineAvailable'])
        self.assertIsNone(provenance['localChanges'])
        with self.assertRaisesRegex(ValueError, 'baseline changed'):
            self.check()
        self.assertFalse(self.upstream.previews)

    def test_changed_installed_copy_after_preparation_blocks_replacement(self):
        (self.source / 'notes.txt').write_text('New notes')
        review = self.check()
        with self.assertRaisesRegex(ValueError, 'revisions'):
            self.upstream.prepare(dict(id=review['id'], revision='main'))
        result = self.upstream.prepare(dict(id=review['id']))
        key = dict(draft=result['draft'], candidate='0')
        comparison = self.manager.comparison(key)
        (self.folder / 'notes.txt').write_text('Late local edit')
        with self.assertRaisesRegex(ValueError, 'changed'):
            self.manager.replace(dict(key, fingerprint=comparison['fingerprint']))
        self.assertEqual((self.folder / 'notes.txt').read_text(), 'Late local edit')
        self.assertEqual(self.record['upstream']['commit'], review['previous'])

    def test_change_during_copy_cannot_produce_a_review(self):
        original = shutil.copytree

        def copy_then_edit(src, destination, *args, **kwargs):
            result = original(src, destination, *args, **kwargs)
            (self.source / 'notes.txt').write_text('Changed during copy')
            return result

        with patch('skilldesk.upstream.shutil.copytree', side_effect=copy_then_edit):
            with self.assertRaisesRegex(ValueError, 'changed'):
                self.check()
        self.assertFalse(self.upstream.previews)
        self.assertFalse(list(Path(self.manager.temporary.name).glob('upstream-*')))

    def test_network_paths_and_pins_are_disabled_for_exports(self):
        workbench = Workbench(self.manager, None, None, None)
        entry = dict(id='one', name='example', folder=str(self.folder))
        with patch.object(workbench, 'entries', return_value=[entry]):
            for op in ('pin', 'upstream-baseline', 'update-check'):
                with self.subTest(op=op), self.assertRaisesRegex(ValueError, 'Claude export'):
                    workbench.handle(dict(op=op, id='one', revision='installed'))
            with self.assertRaisesRegex(ValueError, 'Claude export'):
                self.upstream.check(self.folder, 'main')
            with self.assertRaisesRegex(ValueError, 'Claude export'):
                self.upstream.bootstrap(self.folder)
            self.assertNotIn('pin', self.record)
            for op in ('updates-status', 'updates-check'):
                job = workbench.handle(dict(op=op, ids=['one']))['job']
                for _ in range(200):
                    if not self.manager.busy:
                        break
                    time.sleep(.02)
                result = self.manager.job_status(job)
                self.assertEqual(result['status'], 'complete', result)
                row = result['result']['workbenchResult'][0]
                self.assertEqual(row['status'], 'New export needed')
                self.assertEqual(row['sourceType'], 'claude-export')
                self.assertNotIn('review', row)
        self.assertFalse(self.upstream.previews)
