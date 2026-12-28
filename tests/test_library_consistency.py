"""Cross-feature checks using only disposable projects and local skills."""
import json
from pathlib import Path
import shutil
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from test_http import HttpFixture
from skilldesk.management import Manager
from skilldesk.projects import Projects
from skilldesk.skill_desk import Catalog
from skilldesk.workbench_api import Workbench

TEXT = b'---\nname: example\ndescription: Check a test library.\n---\nFirst version.'


class LibraryConsistencyTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.root = self.base / 'skills'
        self.root.mkdir()
        self.state = self.base / 'state'
        self.enterContext(patch.dict('os.environ', HOME=str(self.base), USERPROFILE=str(self.base),
                                     CODEX_HOME=str(self.base/'.codex'), CLAUDE_CONFIG_DIR=str(self.base/'.claude'),
                                     SKILL_DESK_HOME=str(self.state)))
        self.manager = Manager(self.root, None, self.state)
        self.addCleanup(self.manager.temporary.cleanup)
        self.projects = Projects(self.state)
        self.catalog = Catalog(self.root, self.state / 'cache.json')
        self.tools = Workbench(self.manager, self.catalog, self.projects, None)

    def skill(self, root):
        folder = root / 'example'
        folder.mkdir(parents=True)
        (folder / 'SKILL.md').write_bytes(TEXT)
        return folder

    def project(self, name):
        path = self.base / name
        (path / '.git').mkdir(parents=True)
        return path, self.projects.add(dict(path=str(path)))['id']

    def reconnect(self, project, target):
        preview = self.tools.handle(dict(op='project-reconnect-preview', id=project, path=str(target)))
        self.tools.handle(dict(op='project-reconnect', id=preview['id']))

    def test_reconnect_moves_per_copy_preferences_without_overwriting_a_destination(self):
        from skilldesk.desk_preferences import preference
        from skilldesk.projects import library_prefix
        repo, project = self.project('original')
        folder = self.skill(repo / '.claude/skills')
        moved = self.base / 'changed'
        old_id = library_prefix(folder.parent) + folder.name
        new_id = library_prefix(moved / '.claude/skills') + folder.name
        repo.rename(moved)
        examples = 'insights.examples.'
        template = '{{skill}} Check {{branch}}'
        for key, value in [('quick.templates', {old_id: template}), (examples+old_id, ['Check tests']),
                           (examples+new_id, ['Do not overwrite'])]:
            preference(self.state, dict(op='set', key=key, value=value, revision=0))
        keys = ['quick.templates', examples+old_id, examples+new_id]
        with self.assertRaisesRegex(ValueError, 'already'):
            self.reconnect(project, moved)
        self.assertEqual(self.projects.get(project)['path'], str(repo))
        self.assertEqual(preference(self.state, dict(op='read', keys=keys))[2]['value'], ['Do not overwrite'])
        preference(self.state, dict(op='remove', key=examples+new_id, revision=1))
        self.reconnect(project, moved)
        records = preference(self.state, dict(op='read', keys=keys))
        self.assertEqual([r['value'] for r in records], [{new_id: template}, None, ['Check tests']])
        self.assertEqual([r['revision'] for r in records], [2, 2, 3])

    def test_reconnect_preserves_saved_and_leaves_nested_project_metadata_in_place(self):
        repo, project = self.project('repo')
        nested, child = self.project('repo/nested')
        outer = self.skill(repo / '.claude/skills')
        inner = self.skill(nested / '.agents/skills')
        self.catalog.roots.extend(self.projects.roots())
        self.catalog.refresh(False)
        for folder in (outer, inner):
            self.manager.registry[str(folder)] = dict(kind='Existing')
            self.tools.library.annotate(folder, dict(notes=folder.parent.parent.name))
        self.manager.save()
        self.tools.favorite([row['id'] for row in self.tools.entries()], True)
        moved = self.base / 'moved'
        (moved / '.git').mkdir(parents=True)
        target = moved / '.claude/skills/example'
        shutil.move(outer, target)
        self.reconnect(project, moved)
        self.assertEqual(set(self.manager.registry), {str(target), str(inner)})
        self.assertEqual(set(self.tools.library.data['skills']), {str(target), str(inner)})
        self.assertEqual(len(self.catalog.roots), len(set(self.catalog.roots)))
        entries = self.tools.entries()
        self.assertEqual({entry['project'] for entry in entries}, {project, child})
        self.assertTrue(all(entry['favorite'] for entry in entries))

    def test_reconnect_recognizes_parent_aliases_and_checks_destination_aliases(self):
        # Temp directories can appear under /var and /private/var or an 8.3 name on Windows.
        import os
        import subprocess
        base = self.base / 'canonical'
        base.mkdir()
        alias = self.base / 'alias'
        if os.name == 'nt':
            subprocess.run(['cmd', '/c', 'mklink', '/J', str(alias), str(base)],
                           check=True, capture_output=True)
        else:
            alias.symlink_to(base, target_is_directory=True)
        repo, project = self.project('canonical/repo')
        old = alias / 'repo/.agents/skills/example'
        self.manager.registry[str(old)] = dict(kind='Existing')
        self.manager.save()
        moved = base / 'moved'
        repo.rename(moved)
        conflict = alias / 'moved/.agents/skills/example'
        self.manager.registry[str(conflict)] = dict(kind='Other')
        self.manager.save()
        with self.assertRaisesRegex(ValueError, 'metadata'):
            self.reconnect(project, moved)
        self.assertEqual(self.manager.registry[str(conflict)], dict(kind='Other'))
        del self.manager.registry[str(conflict)]
        self.manager.save()
        self.reconnect(project, moved)
        self.assertEqual(self.manager.registry, {str(moved/'.agents/skills/example'): dict(kind='Existing')})

    def test_reconnect_cannot_replace_existing_notes_or_change_the_registration_on_error(self):
        repo, project = self.project('repo')
        target = self.base / 'another'
        (target / '.git').mkdir(parents=True)
        for path in (repo, target):
            self.tools.library.annotate(path / '.agents/skills/example', dict(notes=path.name))
        with self.assertRaisesRegex(ValueError, 'already'):
            self.reconnect(project, target)
        self.assertEqual(self.projects.get(project)['path'], str(repo))
        self.assertEqual({row['notes'] for row in self.tools.library.data['skills'].values()},
                         {'repo', 'another'})

    def test_recheck_registration_if_another_project_was_added_after_preview(self):
        repo, project = self.project('repo')
        target = self.base / 'elsewhere'
        (target / '.git').mkdir(parents=True)
        preview = self.tools.handle(dict(op='project-reconnect-preview', id=project, path=str(target)))
        self.projects.add(dict(path=str(target)))
        with self.assertRaisesRegex(ValueError, 'already'):
            self.tools.handle(dict(op='project-reconnect', id=preview['id']))
        self.assertEqual(self.projects.get(project)['path'], str(repo))

    def test_reconnect_cannot_leave_a_preview_pointing_at_the_old_repository(self):
        repo, project = self.project('repo')
        other = self.base / 'other'
        (other / '.git').mkdir(parents=True)
        root = repo / '.agents/skills'
        draft = self.manager.stage([self.skill(self.root)], 'Harness Copy', 'Fixture', root, [root])
        with self.assertRaisesRegex(ValueError, 'preview'):
            self.reconnect(project, other)
        self.assertEqual(self.projects.get(project)['path'], str(repo))
        self.manager.discard(draft)
        self.reconnect(project, other)
        self.assertEqual(self.projects.get(project)['path'], str(other))

    def test_reconnect_rejects_empty_path_in_a_repository(self):
        repo, project = self.project('repo')
        # resolve('') ordinarily resolves to the process working directory.
        from contextlib import chdir
        elsewhere = self.base / 'elsewhere'
        (elsewhere / '.git').mkdir(parents=True)
        with chdir(elsewhere), self.assertRaisesRegex(ValueError, 'path'):
            self.tools.handle(dict(op='project-reconnect-preview', id=project, path=''))
        self.assertEqual(self.projects.get(project)['path'], str(repo))

    def test_reconnect_rolls_metadata_back_if_saving_annotations_fails(self):
        repo, project = self.project('repo')
        target = self.base / 'changed'
        (target / '.git').mkdir(parents=True)
        folder = str(repo / '.claude/skills/example')
        self.manager.registry[folder] = dict(kind='Existing')
        self.manager.save()
        self.tools.library.annotate(folder, dict(notes='Keep me'))
        with patch.object(self.tools.library.store, 'save', side_effect=OSError('disk full')):
            with self.assertRaises(OSError):
                self.reconnect(project, target)
        self.assertIn(folder, self.manager.registry)
        self.assertIn(folder, json.loads((self.state / 'origins.json').read_bytes()))
        self.assertEqual(self.projects.get(project)['path'], str(repo))
        self.assertEqual(Projects(self.state).get(project)['path'], str(repo))
        self.assertIn(folder, self.tools.library.data['skills'])

    def test_backup_validates_the_whole_selection_before_writing_any_settings(self):
        path = self.state / 'preferences.json'
        path.write_bytes(b'{"theme":"light"}')
        data = self.tools.backup.export([], include_settings=True)
        path.write_bytes(b'{"theme":"dark"}')
        review = self.tools.backup.preview(data, {self.root})
        choice = dict(index=0, replace=True)
        with self.assertRaisesRegex(ValueError, 'selection'):
            self.tools.handle(dict(op='backup-restore', id=review['id'], selections=[choice, choice]))
        self.assertEqual(path.read_bytes(), b'{"theme":"dark"}')

    def test_backup_preserves_edits_during_recovery_preparation(self):
        folder = self.skill(self.root)
        data = self.tools.backup.export([dict(name='example', folder=folder)])
        review = self.tools.backup.preview(data, {self.root})
        begin = self.manager.transactions.begin
        def changed(*args, **kwargs):
            op = begin(*args, **kwargs)
            (folder / 'notes.txt').write_bytes(b'New edit')
            return op
        with patch.object(self.manager.transactions, 'begin', side_effect=changed):
            result = self.tools.backup.restore(dict(id=review['id'], selections=[dict(index=0, replace=True)]))
        self.assertEqual(result['results'][0]['status'], 'failed')
        self.assertEqual((folder / 'notes.txt').read_bytes(), b'New edit')

    def upstream(self):
        folder = self.skill(self.root)
        shutil.copytree(folder, self.state / 'baselines' / 'fixture')
        origin = dict(repo='https://github.com/fixture/source', path='skill', commit='a' * 40)
        self.manager.registry[str(folder)] = dict(kind='Repo Installed', upstream=origin,
                                                  pin=origin['commit'], baseline='fixture')
        self.manager.save()
        self.catalog.refresh(False)
        return folder

    def replace(self, draft):
        key = dict(draft=draft['draft'], candidate='0')
        review = self.manager.comparison(key)
        self.manager.replace(dict(key, fingerprint=review['fingerprint']))

    def test_only_an_in_place_edit_keeps_the_previous_origin_and_pin(self):
        folder = self.upstream()
        edited = self.tools.handle(dict(op='edit-installed', id='example'))
        self.replace(edited)
        self.assertEqual(self.manager.registry[str(folder)]['pin'], 'a' * 40)
        replacement = self.manager.prepare(dict(content=TEXT.decode() + ' Independent Markdown.'))
        self.replace(replacement)
        record = self.manager.registry[str(folder)]
        self.assertFalse({'pin', 'upstream', 'baseline'} & set(record))
        self.assertEqual(record['kind'], 'Markdown Imported')
        self.assertTrue(any(row['origin'].get('pin') for row in self.manager.listing()['archived']))

    def test_update_preview_expires_when_installation_tracking_changes(self):
        folder = self.upstream()
        def checkout(repo, ref, destination):
            shutil.copytree(folder, destination / 'skill')
            return 'b' * 40
        with patch('skilldesk.upstream.checkout', side_effect=checkout):
            review = self.manager.upstream.check(folder)
        self.manager.upstream.pin(folder, '')
        with self.assertRaisesRegex(ValueError, 'changed'):
            self.manager.upstream.prepare(dict(id=review['id']))
        self.assertFalse(self.manager.drafts)

    def test_upstream_rename_cannot_target_an_unrelated_folder(self):
        folder = self.upstream()
        def checkout(repo, ref, destination):
            source = destination / 'skill'
            source.mkdir(parents=True)
            (source / 'SKILL.md').write_bytes(TEXT.replace(b'example', b'another'))
            return 'b' * 40
        with patch('skilldesk.upstream.checkout', side_effect=checkout):
            review = self.manager.upstream.check(folder)
        with self.assertRaisesRegex(ValueError, 'name'):
            self.manager.upstream.prepare(dict(id=review['id']))
        self.assertEqual((folder / 'SKILL.md').read_bytes(), TEXT)
        self.assertFalse(self.manager.drafts)


class RepositorySelectionTests(HttpFixture):
    def import_preview(self, payload):
        status, data = self.request('/api/import', payload)
        self.assertEqual(status, 200, data)
        job = json.loads(data)['job']
        deadline = time.monotonic() + 5
        while self.manager.busy and time.monotonic() < deadline:
            time.sleep(.01)
        result = self.manager.job_status(job)
        self.assertEqual(result['status'], 'complete', result)
        return result['result']

    def test_repository_selection_stays_in_the_default_library(self):
        def checkout(repo, ref, destination, progress):
            for name, content in [('example', TEXT), ('broken', b'invalid')]:
                source = destination / name
                source.mkdir(parents=True)
                (source / 'SKILL.md').write_bytes(content)
            return 'c' * 40

        with patch('skilldesk.upstream.checkout', side_effect=checkout):
            url = 'https://github.com/fixture/source'
            review = self.import_preview(dict(mode='github', url=url, target='shared'))
            selection = dict(review['request'], revision=review['revision'], selection=['example'])
            preview = self.import_preview(selection)
        self.assertEqual(preview['destination'], str(self.root))
        self.assertEqual(review['request']['target'], 'shared')
