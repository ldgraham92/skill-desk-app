import sys,threading,unittest,tempfile,json
from pathlib import Path
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'src'))
from skilldesk.update_gate import UpdateGate
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from publish_release import manifest
class UpdateTests(unittest.TestCase):
    def test_waits_for_jobs_and_drafts_and_blocks_new_generation(self):
        gate=UpdateGate();manager=SimpleNamespace(lock=threading.RLock(),busy=True,drafts={})
        self.assertFalse(gate.prepare(manager)['ready'])
        manager.busy=False;manager.drafts={'preview':{}}
        self.assertFalse(gate.prepare(manager)['ready'])
        manager.drafts={}
        gate.lock.acquire()
        self.assertFalse(gate.prepare(manager)['ready'])
        gate.lock.release()
        self.assertTrue(gate.prepare(manager)['ready'])
        with self.assertRaises(RuntimeError):gate.author(lambda:'called')
        gate.resume();self.assertEqual(gate.author(lambda:'called'),'called')
    def test_manifest_requires_every_signed_platform(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)
            with self.assertRaises(RuntimeError):manifest(folder,'v0.2.0','notes')
            for target in ['windows-x86_64','darwin-aarch64','linux-x86_64']:
                (folder/f'updater-{target}.json').write_text(json.dumps({target:{'signature':'test-signature','url':'https://github.com/ldgraham92/skill-desk-app/releases/download/v0.2.0/artifact'}}))
            self.assertEqual(len(manifest(folder,'v0.2.0','notes')['platforms']),3)
            with self.assertRaises(RuntimeError):manifest(folder,'v0.2.1','notes')

class FeedMigrationTests(unittest.TestCase):
    def test_existing_updates_branch_without_feed_keeps_ancestry(self):
        from unittest.mock import patch
        import subprocess
        from publish_release import publish_feed
        missing = subprocess.CalledProcessError(1, ['gh'], stderr=b'HTTP 404')
        replies = [b'{"object":{"sha":"existing"}}', missing, b'{"sha":"tree"}', b'{"sha":"commit"}', b'{}']
        with patch('publish_release.gh', side_effect=replies) as api:
            publish_feed({'version': '0.4.1', 'platforms': {}})
        self.assertEqual(api.call_args_list[3].kwargs['data']['parents'], ['existing'])
        self.assertEqual(api.call_args_list[4].args[3], 'PATCH')
        self.assertFalse(api.call_args_list[4].kwargs['data']['force'])

    def test_feed_auth_failure_does_not_create_refs(self):
        from unittest.mock import patch
        import subprocess
        from publish_release import publish_feed
        denied = subprocess.CalledProcessError(1, ['gh'], stderr=b'HTTP 403')
        with patch('publish_release.gh', side_effect=[b'{"object":{"sha":"existing"}}', denied]) as api:
            with self.assertRaises(subprocess.CalledProcessError):
                publish_feed({'version': '0.4.1', 'platforms': {}})
        self.assertEqual(api.call_count, 2)

class AuthorPriorityTests(unittest.TestCase):
    def test_foreground_does_not_queue_behind_background(self):
        from concurrent.futures import ThreadPoolExecutor
        from skilldesk.job_control import cancellation, Cancelled
        gate = UpdateGate()
        manager = SimpleNamespace(lock=threading.RLock(), busy=False, drafts={})
        started, release = threading.Event(), threading.Event()

        def slow():
            started.set()
            release.wait(2)

        with ThreadPoolExecutor() as pool:
            slow_job = pool.submit(gate.author, slow, background=True)
            try:
                self.assertTrue(started.wait(1))
                self.assertEqual(pool.submit(gate.author, lambda: 'ready').result(.5), 'ready')
                self.assertFalse(gate.prepare(manager)['ready'])
                stop = threading.Event()
                stop.set()
                with cancellation(stop), self.assertRaises(Cancelled):
                    gate.author(lambda: self.fail('cancelled call ran'))
            finally:
                release.set()
            slow_job.result()
        self.assertTrue(gate.prepare(manager)['ready'])
