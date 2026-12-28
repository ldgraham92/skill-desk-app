"""Check the same launch path that the stand-alone trial uses, with a synthetic home."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class SampleLibraryTests(unittest.TestCase):
    def test_trial_ignores_overrides_and_keeps_changes_on_relaunch(self):
        with tempfile.TemporaryDirectory() as temp:
            home = Path(temp).resolve()
            outside = home/'unrelated'
            env = dict(os.environ, HOME=temp, USERPROFILE=temp)
            for key in ('SKILL_DESK_ROOT', 'SKILL_DESK_HOME', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR',
                        'XDG_CONFIG_HOME', 'XDG_DATA_HOME'):
                env[key] = str(outside/key)

            def launch():
                run = subprocess.run([sys.executable, str(ROOT/'scripts/preview_service.py'), '--once', '--no-author'], env=env,
                                     capture_output=True, text=True, encoding='utf-8', timeout=15)
                self.assertEqual(run.returncode, 0, run.stderr)
                return json.loads(run.stdout)['skills']

            skills = launch()
            self.assertFalse(outside.exists())
            root = home/'.skill-desk-preview'
            self.assertTrue(all(Path(item['library']).is_relative_to(root) for item in skills))
            self.assertGreaterEqual(len(skills), 10)
            self.assertEqual(sum(item['name']=='code-review' for item in skills), 2)
            example = root/'.agents/skills/code-review/SKILL.md'
            example.write_text(example.read_text(encoding='utf-8')+'\nAn edit.\n', encoding='utf-8')
            removed = root/'.agents/skills/api-design/SKILL.md'
            removed.unlink()
            removed.parent.rmdir()
            launch()
            self.assertIn('An edit.', example.read_text(encoding='utf-8'))
            self.assertFalse(removed.exists())
            self.assertFalse(outside.exists())

    def test_relaunch_rejects_a_linked_library_before_discovery(self):
        with tempfile.TemporaryDirectory() as temp:
            home = Path(temp).resolve()
            trial = home/'.skill-desk-preview'
            trial.mkdir()
            (trial/'.seeded').touch()
            outside = home/'elsewhere'
            outside.mkdir()
            link = trial/'.agents'
            if os.name == 'nt':
                subprocess.run(['cmd', '/c', 'mklink', '/J', str(link), str(outside)],
                               check=True, capture_output=True)
            else:
                link.symlink_to(outside, target_is_directory=True)
            run = subprocess.run([sys.executable, str(ROOT/'scripts/preview_service.py'), '--once'],
                                 env=dict(os.environ, HOME=temp, USERPROFILE=temp),
                                 capture_output=True, text=True, encoding='utf-8', timeout=15)
            self.assertNotEqual(run.returncode, 0)
            self.assertIn('linked files or folders', run.stderr)
            self.assertEqual(list(outside.iterdir()), [])
