"""Real loopback requests to an isolated app with no live providers."""
from concurrent.futures import ThreadPoolExecutor
import http.client
import json
from pathlib import Path
import re
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'src'))
from skilldesk import skill_desk as app


class HttpTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve()
        self.enterContext(patch.object(Path, 'home', return_value=self.home))
        self.enterContext(patch.object(app, 'UPDATE_GATE', app.UpdateGate()))
        self.enterContext(patch.object(app, 'AUTHOR', autospec=True))
        self.root = self.home/'skills'
        self.root.mkdir()
        self.catalog = app.Catalog(self.root, self.home/'cache')
        self.manager = app.Manager(self.root, app.AUTHOR, state=self.home/'state')
        self.addCleanup(self.manager.temporary.cleanup)
        ready = threading.Event()
        run = app.ThreadingHTTPServer.serve_forever

        def start(server):
            self.server = server
            self.port = server.server_port
            ready.set()
            run(server, poll_interval=.02)

        self.enterContext(patch.object(app.ThreadingHTTPServer, 'serve_forever', start))
        thread = threading.Thread(target=app.serve, args=(self.catalog, 0, False, self.manager), daemon=True)
        thread.start()
        self.assertTrue(ready.wait(4))
        self.addCleanup(thread.join, 3)
        self.addCleanup(self.server.shutdown)
        self.token = re.search(rb'window.skillDeskToken="([^"]+)"', self.request('/')[1]).group(1).decode()

    def request(self, path, data=None, **headers):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            if data is not None:
                headers = {'Content-Type': 'application/json', 'Origin': f'http://127.0.0.1:{self.port}',
                           'X-Skill-Desk-Token': self.token, **headers}
                headers = {k:v for k,v in headers.items() if v is not None}
            conn.request('GET' if data is None else 'POST', path,
                         None if data is None else json.dumps(data), headers)
            response = conn.getresponse()
            return response.status, response.read()
        finally:
            conn.close()

    def test_slow_readiness(self):
        started, finish = threading.Event(), threading.Event()
        def slow():
            started.set()
            finish.wait(2)
            return []
        with patch.object(app, 'check_all', slow), ThreadPoolExecutor() as pool:
            job = pool.submit(self.request, '/api/readiness', {})
            try:
                self.assertTrue(started.wait(1))
                start = time.monotonic()
                for endpoint in ('skills', 'manage'):
                    self.assertEqual(self.request('/api/'+endpoint)[0], 200)
                self.assertLess(time.monotonic()-start, .8)
            finally:
                finish.set()
            self.assertEqual(job.result()[0], 200)

    def test_upload_cannot_commit_after_update_prepare(self):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=3)
        self.addCleanup(conn.close)
        body = b'{"theme":"light"}'
        conn.putrequest('POST', '/api/preferences')
        conn.putheader('Origin', f'http://127.0.0.1:{self.port}')
        conn.putheader('X-Skill-Desk-Token', self.token)
        conn.putheader('Content-Type', 'application/json')
        conn.putheader('Content-Length', str(len(body)))
        conn.endheaders(body[:2])
        self.assertTrue(json.loads(self.request('/api/update-prepare', {})[1])['ready'])
        conn.send(body[2:])
        self.assertEqual(conn.getresponse().status, 400)
        self.assertFalse((self.manager.state/'preferences.json').exists())

    def post(self, endpoint, **data):
        status, body = self.request('/api/'+endpoint, data)
        self.assertEqual(status, 200, body)
        return json.loads(body)

    def test_agent_and_project_archive(self):
        project = self.home/'repo'
        (project/'.git').mkdir(parents=True)
        self.post('project-add', path=str(project), name='Test')
        agent = self.home/'.claude/skills'
        self.catalog.roots.append(agent)
        linked = project/'.cursor/skills'
        target = self.home/'real'
        for folder in (self.root/'example', agent/'example', target):
            folder.mkdir(parents=True)
            (folder/'SKILL.md').write_bytes(b'---\nname: example\ndescription: Test\n---\nHello')
        linked.mkdir(parents=True)
        (linked/'example').symlink_to(target, target_is_directory=True)
        self.catalog.refresh(False)
        def listing():
            return json.loads(self.request('/api/manage')[1])
        items = {Path(x['location']).parent:x for x in listing()['installed']}
        for root in (agent, linked):
            item = items[root]
            self.assertFalse(item.get('readOnly'))
            if root == agent:
                self.post('archive', id=item['id'], root=str(self.root), fingerprint=item['fingerprint'])
            else:
                result = self.post('workbench', op='batch', ids=[item['id']], action='archive',
                                   fingerprints={item['id']:item['fingerprint']})
                self.assertEqual(result['results'][0]['status'], 'done', result)
            self.assertFalse((root/'example').exists())
            self.assertTrue((self.root/'example').exists() and target.exists())
            self.post('restore', token=listing()['archived'][0]['token'])
            self.assertEqual((root/'example').is_symlink(), root == linked)

    def test_exit_review_preserves_and_saves_drafts(self):
        self.assertEqual(self.post('exit-review')['drafts'],0)
        draft=self.manager.prepare(dict(content='---\nname: draft\ndescription: Test\n---\nInstructions.'))
        review=self.post('exit-review')
        self.assertEqual(review['drafts'],1)
        self.post('exit-choice', choice='stay')
        self.assertIn(draft['draft'],self.manager.drafts)
        self.post('exit-choice', choice='save')
        self.assertEqual(len(self.manager.saved_drafts()),1)
        self.assertEqual(self.post('exit-review')['drafts'],0)
        self.assertTrue(self.post('update-prepare')['ready'])

    def test_review_sync_checks_destination_and_archives(self):
        other=self.home/'.claude/skills'
        self.catalog.roots.append(other)
        for root in (self.root,other):
            folder=root/'repeat'
            folder.mkdir(parents=True)
            (folder/'SKILL.md').write_bytes(b'---\nname: repeat\ndescription: Test\n---\nBody')
        policy=other/'repeat/policy.txt'
        policy.write_bytes(b'different')
        self.catalog.refresh(False)
        target=next(k for k in self.catalog.files if k!='repeat')
        review=self.post('workbench',op='sync-review',source='repeat',targets=[target])['reviews'][0]
        self.assertIn('policy.txt',review['removed'])
        self.assertTrue(policy.exists())
        self.post('replace',draft=review['draft'],candidate='0',fingerprint=review['fingerprint'])
        self.assertFalse(policy.exists())
        self.assertEqual(next((self.manager.state/'archive').glob('*/skill/policy.txt')).read_bytes(),b'different')
