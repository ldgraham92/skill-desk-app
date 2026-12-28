"""Exercise the preview copy against disposable library trees only."""
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from skilldesk.preview_copy import CopyBudget, copy_library


def put(path, value=b'example'):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(value)
    return path


def link_directory(target, alias):
    if os.name == 'nt':
        # Directory junctions are common for shared Windows skills.
        subprocess.run(['cmd.exe', '/d', '/c', 'mklink', '/J', str(alias), str(target)],
                       check=True, capture_output=True)
    else:
        alias.symlink_to(target, target_is_directory=True)


class PreviewCopyTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name).resolve()
        self.library = self.base/'library'
        self.library.mkdir()
        self.profile = self.base/'staging'
        self.destination = self.profile/'.agents/skills'
        self.budget = CopyBudget(profile=self.profile)

    def copy(self):
        return copy_library(self.library, self.destination, self.budget)

    def test_catalog_scope_preserves_bytes_and_private_independent_copies(self):
        text = b'\xef\xbb\xbf---\r\nname: example\r\ndescription: Try this.\r\n---\r\nTest.'
        original = put(self.library/'example/SKILL.md', text)
        script = put(self.library/'example/scripts/run', b'\xff\x00')
        script.chmod(0o755)
        put(self.library/'bad/SKILL.md', b'invalid metadata\xff')
        put(self.library/'unrelated/nested/SKILL.md')
        put(self.library/'.system/internal/SKILL.md')
        put(self.library/'README.md')
        self.assertEqual(self.copy(), dict(copied=2, skipped=0, omitted=0, unavailable=0))
        self.assertEqual({p.name for p in self.destination.iterdir()}, {'example', 'bad'})
        self.assertEqual((self.destination/'bad/SKILL.md').read_bytes(), b'invalid metadata\xff')
        copied = self.destination/'example/SKILL.md'
        self.assertEqual(copied.read_bytes(), text)
        self.assertFalse(copied.samefile(original))
        self.assertEqual((self.destination/'example/scripts/run').read_bytes(), b'\xff\x00')
        if os.name != 'nt':
            self.assertEqual(stat.S_IMODE(self.destination.stat().st_mode), 0o700)
            self.assertEqual(stat.S_IMODE(copied.stat().st_mode), 0o600)
            self.assertEqual(stat.S_IMODE((self.destination/'example/scripts/run').stat().st_mode), 0o700)
        copied.write_bytes(b'my preview edit')
        self.assertEqual(original.read_bytes(), text)
        with self.assertRaises(FileExistsError):
            self.copy()
        self.assertEqual(copied.read_bytes(), b'my preview edit')

    def test_materializes_only_the_skill_alias_and_rejects_linked_contents(self):
        real = self.base/'original'
        put(real/'SKILL.md')
        put(real/'refs/readme.md')
        put(self.base/'outside/secret')
        link_directory(real, self.library/'skill')
        link_directory(self.base/'outside', real/'private')
        link_directory(real, real/'recursive')
        (real/'linked.md').symlink_to(real/'refs/readme.md')
        entry = self.library/'linked-instructions'
        entry.mkdir()
        (entry/'SKILL.md').symlink_to(real/'SKILL.md')
        (self.library/'dangling').symlink_to(self.base/'gone', target_is_directory=True)
        os.link(real/'refs/readme.md', entry/'also-linked.md')
        self.assertEqual(self.copy(), dict(copied=1, skipped=2, omitted=4, unavailable=0))
        copied = self.destination/'skill'
        self.assertFalse(copied.is_symlink())
        self.assertEqual(copied.resolve(), copied)
        self.assertEqual({f.name for f in copied.rglob('*')}, {'SKILL.md', 'refs'})
        (copied/'SKILL.md').write_bytes(b'edit')
        self.assertEqual((real/'SKILL.md').read_bytes(), b'example')

    def test_excludes_credentials_dependencies_version_control_and_special_files(self):
        folder = self.library/'skill'
        put(folder/'SKILL.md')
        put(folder/'agents/openai.yaml')
        names = ['.Git/objects/file', 'node_modules/lib/index.js', 'refs/.env.test', '.ENV',
                 '.aws/credentials', '.ssh/id_rsa', 'auth.json', 'credentials.json', 'secret.pem',
                 'scripts/__pycache__/module.pyc', '.venv/bin/python']
        for name in names:
            put(folder/name)
        if hasattr(os, 'mkfifo'):
            os.mkfifo(folder/'pipe')
            names.append('pipe')
        self.assertEqual(self.copy()['omitted'], len(names))
        self.assertEqual({p.relative_to(self.destination/'skill').as_posix()
                          for p in (self.destination/'skill').rglob('*') if p.is_file()},
                         {'SKILL.md', 'agents/openai.yaml'})

    def test_limits_are_shared_across_agents_and_skip_oversized_files(self):
        put(self.library/'a/SKILL.md', b'12345')
        put(self.library/'b/SKILL.md', b'123')
        put(self.library/'b/optional', b'456')
        put(self.library/'b/small', b'78')
        another = self.base/'another'
        put(another/'c/SKILL.md', b'1234')
        put(another/'d/SKILL.md', b'12')
        put(another/'e/SKILL.md', b'1')
        self.budget = CopyBudget(self.profile, max_skills=2, max_bytes=8,
                                 max_skill_bytes=5, max_file_bytes=4)
        self.assertEqual(self.copy(), dict(copied=1, skipped=1, omitted=1, unavailable=0))
        self.assertEqual({p.name for p in (self.destination/'b').iterdir()}, {'SKILL.md', 'small'})
        self.assertFalse((self.destination/'a').exists())
        target = self.profile/'.claude/skills'
        self.assertEqual(copy_library(another, target, self.budget),
                         dict(copied=1, skipped=2, omitted=0, unavailable=0))
        self.assertEqual({p.name for p in target.iterdir()}, {'d'})
        self.assertEqual((self.budget.files, self.budget.skills, self.budget.bytes), (3, 2, 7))

    def test_file_and_traversal_limits_also_bound_empty_files(self):
        put(self.library/'a/SKILL.md')
        for i in range(20):
            put(self.library/f'a/note-{i}', b'')
        self.budget = CopyBudget(self.profile, max_files=3, max_entries=8)
        counts = self.copy()
        self.assertEqual(counts['copied'], 1)
        self.assertGreater(counts['omitted'], 0)
        self.assertEqual(len(list((self.destination/'a').iterdir())), 3)
        self.assertEqual(self.budget.entries, 8)

    def test_disappearing_or_unreadable_files_do_not_hide_other_skills(self):
        missing = put(self.library/'disappearing/SKILL.md')
        put(self.library/'healthy/SKILL.md')
        blocked = put(self.library/'healthy/notes.txt')
        original = os.open
        def open_file(path, *args, **kwargs):
            if path == missing:
                missing.unlink()
            if path == blocked:
                raise PermissionError
            return original(path, *args, **kwargs)
        with patch('skilldesk.preview_copy.os.open', side_effect=open_file):
            self.assertEqual(self.copy(), dict(copied=1, skipped=1, omitted=1, unavailable=0))
        self.assertFalse((self.destination/'disappearing').exists())
        self.assertTrue((self.destination/'healthy/SKILL.md').is_file())
        self.assertFalse((self.destination/'healthy/notes.txt').exists())
        self.assertEqual(blocked.read_bytes(), b'example')

    def test_skill_names_are_not_filtered_like_supporting_files(self):
        put(self.library/'build/SKILL.md')
        put(self.library/'build/node_modules/ignored')
        put(self.library/'build/refs/notes.md')
        self.assertEqual(self.copy(), dict(copied=1, skipped=0, omitted=1, unavailable=0))
        self.assertEqual((self.destination/'build/refs/notes.md').read_bytes(), b'example')

    def test_changed_files_are_omitted_without_partial_copies(self):
        put(self.library/'healthy/SKILL.md')
        growing = put(self.library/'healthy/notes.md', b'a')
        self.budget.max_file_bytes = 8
        original = os.open
        def open_file(path, *args, **kwargs):
            if path == growing:
                growing.write_bytes(b'a' * 1000)
            return original(path, *args, **kwargs)
        with patch('skilldesk.preview_copy.os.open', side_effect=open_file):
            self.assertEqual(self.copy(), dict(copied=1, skipped=0, omitted=1, unavailable=0))
        self.assertFalse((self.destination/'healthy/notes.md').exists())
        self.assertEqual(growing.read_bytes(), b'a' * 1000)

    def test_missing_and_unavailable_roots_leave_an_empty_library(self):
        missing = self.base/'missing'
        self.assertEqual(copy_library(missing, self.destination, self.budget),
                         dict(copied=0, skipped=0, omitted=0, unavailable=0))
        self.assertFalse(missing.exists())
        self.assertEqual(list(self.destination.iterdir()), [])
        destination = self.profile/'other'
        with patch('skilldesk.preview_copy.os.scandir', side_effect=PermissionError):
            self.assertEqual(copy_library(self.library, destination, self.budget),
                             dict(copied=0, skipped=0, omitted=0, unavailable=1))
        self.assertEqual(list(destination.iterdir()), [])

    def test_profile_cannot_be_copied_into_itself_or_redirected_into_a_library(self):
        put(self.profile/'SKILL.md')
        link_directory(self.profile, self.library/'profile')
        self.assertEqual(self.copy()['skipped'], 1)
        self.assertEqual(list(self.destination.iterdir()), [])
        link_directory(self.library, self.profile/'redirect')
        with self.assertRaises(ValueError):
            copy_library(self.library, self.profile/'redirect/skills', self.budget)
        with self.assertRaises(ValueError):
            copy_library(self.library, self.profile/'../library/skills', self.budget)
        with self.assertRaises(ValueError):
            copy_library(self.library, self.library/'skills', self.budget)
        self.assertFalse((self.library/'skills').exists())
        nonexistent = self.profile/'missing'
        with self.assertRaises(ValueError):
            copy_library(nonexistent, nonexistent, self.budget)
        self.assertFalse(nonexistent.exists())
