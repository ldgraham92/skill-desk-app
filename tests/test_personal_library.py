"""The personal desktop build must never bind the service to a source library."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'src'))
from skilldesk import personal_library


class PersonalLibraryTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.base = Path(directory.name).resolve()
        self.profile = self.base/personal_library.PROFILE
        self.env = dict(os.environ, HOME=str(self.base), USERPROFILE=str(self.base),
                        SKILL_DESK_HOME=str(self.base/'regular'), CODEX_HOME=str(self.base/'codex'),
                        CLAUDE_CONFIG_DIR=str(self.base/'claude'), XDG_CONFIG_HOME=str(self.base/'config'))
        self.env.pop('SKILL_DESK_ROOT', None)

    def launch(self, *args, succeeds=True):
        run = subprocess.run([sys.executable, str(ROOT/'scripts/personal_service.py'), '--once', *args],
                             env=self.env, capture_output=True, timeout=25)
        if succeeds:
            self.assertEqual(run.returncode, 0, run.stderr)
            return json.loads(run.stdout)['skills']
        self.assertNotEqual(run.returncode, 0)
        return run.stderr

    def skill(self, folder, name):
        file = self.base/folder/'skills'/name/'SKILL.md'
        file.parent.mkdir(parents=True)
        file.write_bytes(f'---\nname: {name}\ndescription: Task.\n---\nOriginal\n'.encode('utf-8'))
        return file

    def test_each_agent_is_copied_once_without_importing_private_state(self):
        folders = ['.agents', 'codex', 'claude', 'config/opencode', '.cursor']
        originals = [self.skill(folder, 'task-'+str(i)) for i, folder in enumerate(folders)]
        (self.base/'codex/history.jsonl').write_bytes(b'SYNTHETIC_HISTORY')
        (self.base/'regular').mkdir()
        (self.base/'regular/preferences.json').write_bytes(b'{"saved":["private"]}')
        skills = self.launch()
        self.assertEqual({s['name'] for s in skills}, {p.parent.name for p in originals})
        self.assertTrue(all(Path(s['library']).is_relative_to(self.profile) for s in skills))
        self.assertFalse((self.profile/'.codex/history.jsonl').exists())
        self.assertNotIn(b'private', (self.profile/'state/preferences.json').read_bytes())
        example = self.profile/'.agents/skills/task-0/SKILL.md'
        data = example.read_bytes()
        example.write_bytes(data+b'Edited in preview.')
        originals[1].unlink()
        self.skill('.agents', 'later')
        self.assertEqual(len(self.launch()), 5)
        self.assertEqual(example.read_bytes(), data+b'Edited in preview.')
        self.assertEqual(originals[0].read_bytes(), data)
        self.assertFalse((self.profile/'.agents/skills/later').exists())
        self.assertEqual((self.base/'regular/preferences.json').read_bytes(), b'{"saved":["private"]}')

    def test_registered_projects_use_private_stand_ins_and_cannot_redirect_after_restart(self):
        source = self.skill('repo/.cursor', 'review')
        (self.base/'repo/.git').mkdir()
        (self.base/'repo/private.txt').write_bytes(b'not a skill')
        state = self.base/'regular'
        state.mkdir()
        project = dict(id='original', name='Garden', path=str(self.base/'repo'), notes={'cursor':'private'})
        (state/'projects.json').write_text(json.dumps([project]), encoding='utf-8')
        self.launch()
        record = self.profile/'state/projects.json'
        row, = json.loads(record.read_bytes())
        path = Path(row['path'])
        self.assertTrue(path.is_relative_to(self.profile/'projects'))
        self.assertEqual(row['name'], 'Garden')
        self.assertNotIn('notes', row)
        self.assertFalse((path/'private.txt').exists())
        copied = path/'.cursor/skills/review/SKILL.md'
        self.assertFalse(copied.samefile(source))
        copied.write_bytes(b'Edited in preview')
        self.assertNotEqual(copied.read_bytes(), source.read_bytes())
        row['path'] = project['path']
        record.write_text(json.dumps([row]), encoding='utf-8')
        self.assertIn(b'outside the personal preview', self.launch(succeeds=False))
        self.assertEqual(json.loads((state/'projects.json').read_bytes()), [project])

    def test_existing_preview_refreshes_only_synced_claude_skills(self):
        self.skill('.agents', 'editable')
        self.launch()
        edited = self.profile/'.agents/skills/editable/SKILL.md'
        edited.write_bytes(edited.read_bytes()+b'Local changes')
        source = self.base/'claude/skills/synced/account-123/motion-rules'
        source.mkdir(parents=True)
        file = source/'SKILL.md'
        file.write_bytes(b'---\nname: motion-rules\ndescription: Updated rules\n---\nTest')
        (source/'.env').write_bytes(b'synthetic')
        self.skill('claude', 'created-after-preview')
        rows = self.launch()
        self.assertEqual({r['name'] for r in rows}, {'editable','motion-rules'})
        item = next(r for r in rows if r['name']=='motion-rules')
        self.assertTrue(item['readOnly'])
        self.assertTrue(Path(item['library']).is_relative_to(self.profile))
        self.assertFalse(list(self.profile.rglob('.env')))
        file.write_bytes(file.read_bytes().replace(b'Updated rules', b'Current rules'))
        after = next(r for r in self.launch() if r['name']=='motion-rules')
        self.assertEqual(after['id'], item['id'])
        self.assertEqual(after['description'], 'Current rules')
        self.assertTrue(edited.read_bytes().endswith(b'Local changes'))
        self.assertTrue((source/'.env').is_file())
        file.unlink()
        self.assertEqual([r['name'] for r in self.launch()], ['editable'])

    def test_first_copy_reserves_only_the_claude_sync_container(self):
        ordinary = self.skill('.agents', 'synced')
        # An unexpected top-level document must not cause the entire sync
        # container to be copied as a user-editable skill.
        container = self.skill('claude', 'synced').parent
        group = container / 'account-123456789-should-not-be-stored'
        item = group / 'synced'
        item.mkdir(parents=True)
        (item / 'SKILL.md').write_bytes(ordinary.read_bytes())
        rows = self.launch()
        self.assertEqual(sorted(bool(row.get('readOnly')) for row in rows), [False, True])
        self.assertEqual((self.profile / '.agents/skills/synced/SKILL.md').read_bytes(), ordinary.read_bytes())
        cache = self.profile / '.claude/skills/synced'
        self.assertFalse((cache / 'SKILL.md').exists())
        cached_group, = [path for path in cache.iterdir() if path.is_dir()]
        self.assertRegex(cached_group.name, r'^[0-9a-f]{16}$')
        self.assertTrue((cached_group / 'synced/SKILL.md').is_file())
        self.assertFalse((cache / group.name).exists())

    def test_alias_to_claude_synced_skill_cannot_create_an_editable_copy(self):
        source = self.base / 'claude/skills/synced/account/rules'
        source.mkdir(parents=True)
        (source / 'SKILL.md').write_bytes(b'---\nname: rules\ndescription: Shared rules\n---\nTest')
        alias = self.base / '.agents/skills/rules'
        alias.parent.mkdir(parents=True)
        if os.name == 'nt':
            subprocess.run(['cmd.exe', '/d', '/c', 'mklink', '/J', str(alias), str(source)],
                           check=True, capture_output=True)
        else:
            alias.symlink_to(source, target_is_directory=True)
        synced, = self.launch()
        self.assertTrue(synced['readOnly'])
        self.assertFalse((self.profile / '.agents/skills/rules').exists())
        self.assertTrue((alias / 'SKILL.md').samefile(source / 'SKILL.md'))

    def test_temporary_directory_errors_keep_the_last_synced_snapshot(self):
        container = self.base / 'claude/skills/synced'
        group = container / 'account'
        skill = group / 'rules'
        skill.mkdir(parents=True)
        entry = skill / 'SKILL.md'
        original = b'---\nname: rules\ndescription: Initial rules\n---\nOriginal'
        entry.write_bytes(original)
        self.launch()
        cache = self.profile / '.claude/skills/synced'
        cached, = cache.glob('*/rules/SKILL.md')
        changed = original.replace(b'Initial rules', b'Updated rules')
        entry.write_bytes(changed)
        scan, listing = os.scandir, Path.iterdir
        for blocked in (container, group, skill):
            def deny_listing(path):
                if path == blocked:
                    raise PermissionError('Synthetic inaccessible directory')
                return listing(path)

            def denied(path):
                if not isinstance(path, int) and Path(path) == blocked:
                    raise PermissionError('Synthetic inaccessible directory')
                return scan(path)

            with self.subTest(blocked=blocked), patch.dict(os.environ, self.env, clear=True), patch(
                    'os.scandir', side_effect=denied), patch.object(Path, 'iterdir', deny_listing):
                counts = personal_library._refresh_synced(self.profile)
                self.assertTrue(counts.get('syncStale'), counts)
                self.assertGreater(counts['syncSkipped'], 0)
                self.assertEqual(counts['synced'], 1)
                self.assertEqual(cached.read_bytes(), original)
                self.assertEqual(entry.read_bytes(), changed)
        with patch.dict(os.environ, self.env, clear=True):
            counts = personal_library._refresh_synced(self.profile)
        self.assertFalse(counts.get('syncStale'))
        self.assertEqual(counts['syncSkipped'], 0)
        self.assertEqual(cached.read_bytes(), changed)

    def test_honors_custom_source_but_rejects_live_root_overrides(self):
        self.skill('.agents', 'unselected')
        self.skill('custom', 'custom')
        self.env['SKILL_DESK_ROOT'] = str(self.base/'custom/skills')
        self.assertEqual([row['name'] for row in self.launch()], ['custom'])
        self.launch('--root', str(self.base/'unregistered'), succeeds=False)
        self.assertFalse((self.base/'unregistered').exists())

    def test_does_not_publish_a_half_copied_library(self):
        with patch.dict(os.environ, self.env, clear=True), patch.object(
                personal_library, 'copy_library', side_effect=OSError('disk full')):
            with self.assertRaisesRegex(OSError, 'disk full'):
                personal_library.configure()
        self.assertFalse(self.profile.exists())
        self.assertEqual(list(self.base.glob('.skill-desk-copy-*')), [])

    def test_preexisting_unrelated_profile_is_never_replaced(self):
        self.profile.mkdir()
        note = self.profile/'mine.txt'
        note.write_bytes(b'existing')
        self.launch(succeeds=False)
        self.assertEqual(list(self.profile.iterdir()), [note])
        self.assertEqual(note.read_bytes(), b'existing')
