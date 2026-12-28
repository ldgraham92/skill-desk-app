"""Real loopback requests to an isolated app with no live providers."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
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


class HttpFixture(unittest.TestCase):
    serve_forever = staticmethod(app.ThreadingHTTPServer.serve_forever)
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve()
        self.enterContext(patch.object(Path, 'home', return_value=self.home))
        self.enterContext(patch.dict('os.environ', HOME=str(self.home), USERPROFILE=str(self.home),
                                     CODEX_HOME=str(self.home/'.codex'), CLAUDE_CONFIG_DIR=str(self.home/'.claude'),
                                     XDG_CONFIG_HOME=str(self.home/'.config'), SKILL_DESK_HOME=str(self.home/'state')))
        self.enterContext(patch.object(app, 'UPDATE_GATE', app.UpdateGate()))
        self.enterContext(patch.object(app, 'AUTHOR', autospec=True))
        self.root = self.home/'skills'
        self.root.mkdir()
        self.catalog = app.Catalog(self.root, self.home/'cache')
        self.manager = app.Manager(self.root, app.AUTHOR, state=self.home/'state')
        self.addCleanup(self.manager.temporary.cleanup)
        self.enterContext(self.start_server(self.manager))

    @contextmanager
    def start_server(self, manager):
        ready = threading.Event()
        run = self.serve_forever

        def start(server):
            self.server = server
            self.port = server.server_port
            ready.set()
            run(server, poll_interval=.02)

        with patch.object(app.ThreadingHTTPServer, 'serve_forever', start):
            thread = threading.Thread(target=app.serve, args=(self.catalog, 0, False, manager), daemon=True)
            thread.start()
            self.assertTrue(ready.wait(4))
            try:
                self.token = re.search(rb'window.skillDeskToken="([^"]+)"', self.request('/')[1]).group(1).decode()
                yield
            finally:
                self.server.shutdown()
                thread.join(3)
                self.assertFalse(thread.is_alive())

    def request(self, path, data=None, **headers):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            if data is not None:
                headers = {'Content-Type': 'application/json', 'Origin': f'http://127.0.0.1:{self.port}',
                           'X-Skill-Desk-Token': self.token, **headers}
                headers = {k:v for k,v in headers.items() if v is not None}
            # http.client normally sends headers and body separately. For early
            # rejections Windows can reset the connection on that second write.
            # Write the whole fixture request once, including any invalid body.
            chunks = []
            with patch.object(conn, 'send', side_effect=chunks.append):
                conn.request('GET' if data is None else 'POST', path,
                             None if data is None else json.dumps(data), headers)
            conn.send(b''.join(chunks))
            response = conn.getresponse()
            self.response_headers = response.headers
            return response.status, response.read()
        finally:
            conn.close()


class HttpTests(HttpFixture):
    def restore_server(self, original):
        self.server, self.port, self.token = original

    def test_local_artwork_survives_restart_and_refuses_stale_edits(self):
        route = '/api/desk-preference'
        key = 'artwork.Δ/../../private'
        read = dict(op='read', keys=[key])
        self.assertEqual(json.loads(self.request(route, read)[1]), [{}])
        write = dict(op='set', key=key, value={'id': 'design'}, revision=0)
        self.assertEqual(self.request(route, write, **{'X-Skill-Desk-Token': 'invalid'})[0], 403)
        self.assertEqual(self.request(route, write)[0], 200)
        self.assertEqual(self.request(route, write)[0], 400)
        self.assertFalse(list(self.root.iterdir()))
        self.assertEqual(len(list((self.manager.state/'desk-preferences').glob('*.json'))), 1)
        original = self.server, self.port, self.token
        self.addCleanup(self.restore_server, original)
        with self.start_server(self.manager):
            row, = json.loads(self.request(route, read)[1])
            self.assertEqual(row['value'], {'id': 'design'})
            self.assertEqual(self.request(route, dict(op='remove', key=key, revision=row['revision']))[0], 200)
            self.assertIsNone(json.loads(self.request(route, read)[1])[0]['value'])
            self.assertEqual(self.request(route, write)[0], 400)
            self.assertEqual(self.request(route, dict(op='read', keys=[key]*33))[0], 400)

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

    def test_every_action_enforces_request_envelope(self):
        actions = """
        update-prepare update-resume native-test-report workbench provider-models provider-test
        exit-finish exit-review exit-choice exit-poll descriptions readiness diagnostics job-cancel
        feedback-preview recommendation-choice installation-rate installation-undo-preview
        installation-undo project-notes project-add project-remove usage-preview usage-deep-preview
        usage-discard recommend preferences provider nearby-start nearby-status nearby-stop
        nearby-probe nearby-decide nearby-send package-export package-save collection-save
        package-preview claude-preview nearby-preview collection-preview draft-edit draft-validate draft-file
        draft-revision draft-save draft-revise saved-drafts draft-reopen draft-delete draft-resume
        library-health copy-comparison duplicate-preview multi-copy-preview copy-preview create
        import install replace comparison discard archive restore
        """
        for action in actions.split():
            path = '/api/'+action
            with self.subTest(action=action):
                for token in (None,'wrong'):
                    self.assertEqual(self.request(path,{},**{'X-Skill-Desk-Token':token})[0],403)
                self.assertEqual(self.request(path,[])[0],400)
                self.assertEqual(self.request(path,{},**{'Content-Length':'134000001'})[0],413)
                self.assertEqual(self.request(path,{},**{'Content-Type':'text/plain'})[0],415)

    def test_action_limits_and_invalid_fields(self):
        for name, limit in (('preferences',350_000), ('draft-edit',600_000), ('draft-validate',600_000),
                            ('workbench',134_000_000), ('package-preview',134_000_000), ('claude-preview',134_000_000)):
            with self.subTest(name=name):
                self.assertEqual(self.request('/api/'+name,{},**{'Content-Length':str(limit+1)})[0],413)
        for name, data in [('workbench',dict(op=['archive'])), ('preferences',dict(theme='invalid')),
                           ('archive',dict(id='absent')), ('nearby-decide',dict(accept='true')),
                           ('project-add',dict(path='')), ('exit-choice',dict(choice='unknown'))]:
            with self.subTest(name=name):
                self.assertEqual(self.request('/api/'+name,data)[0],400)
        self.assertEqual(self.request('/api/not-registered',{})[0],404)
        self.assertFalse((self.manager.state/'preferences.json').exists())

    def test_request_authority_and_registration(self):
        repo = self.home/'repo'
        (repo/'.git').mkdir(parents=True)
        data=dict(path=str(repo),name='Synthetic project')
        for headers in ({'Host':'invalid.example'},{'Origin':'null'},{'Origin':'https://untrusted.example'}):
            self.assertEqual(self.request('/api/project-add',data,**headers)[0],403)
            self.assertEqual(json.loads(self.request('/api/projects')[1]),[])
        project=self.post('project-add',**data)
        self.assertEqual(project['path'],str(repo.resolve()))
        self.post('project-notes',id=project['id'],agent='codex',notes='Check local files')
        self.post('project-remove',id=project['id'])
        self.assertEqual(json.loads(self.request('/api/projects')[1]),[])

    def test_concurrent_install_and_reviewed_undo(self):
        drafts=[self.manager.prepare(dict(content=self.text)) for _ in range(2)]
        with ThreadPoolExecutor(2) as pool:
            jobs=[pool.submit(self.request,'/api/install',dict(draft=d['draft'],candidate='0')) for d in drafts]
            self.assertEqual(sorted(job.result()[0] for job in jobs),[200,400])
        for d in drafts:self.post('discard',draft=d['draft'])
        record=json.loads(self.request('/api/installation-history')[1])[0]
        self.post('installation-rate',id=record['id'],rating='useful')
        preview=self.post('installation-undo-preview',id=record['id'])
        self.post('installation-undo',preview=preview['preview'])
        self.assertFalse((self.root/'fixture').exists())

    text='---\nname: fixture\ndescription: Verify the test fixture\n---\nInstructions.'

    def test_claude_synced_skill_is_browseable_but_never_a_write_target(self):
        root = self.home/'.claude/skills'
        source = root/'synced/account-id/fixture'
        source.mkdir(parents=True)
        (source/'SKILL.md').write_bytes(self.text.encode())
        self.catalog.roots.append(root)
        self.catalog.refresh()
        row, = json.loads(self.request('/api/manage')[1])['installed']
        self.assertTrue(row['readOnly'])
        self.assertEqual(self.request('/instructions/'+row['id'])[1], self.text.encode())
        for op in ['edit-installed', 'rollback-preview']:
            status, data = self.request('/api/workbench', dict(op=op, id=row['id']))
            self.assertEqual(status, 400)
            self.assertIn(b'read-only', data)
        self.assertEqual(self.request('/api/archive', dict(id=row['id'], fingerprint=row['fingerprint']))[0], 400)
        batch = self.post('workbench', op='batch', ids=[row['id']], action='archive',
                          fingerprints={row['id']: row['fingerprint']})
        self.assertEqual(batch['results'][0]['status'], 'failed')
        self.assertEqual((source/'SKILL.md').read_bytes(), self.text.encode())
        self.assertFalse(self.manager.drafts)

    def test_project_export_update_keeps_scope_and_leaves_same_named_sync_alone(self):
        import base64
        def export(text):
            return [dict(name='SKILL.md', data=base64.b64encode(text.encode()).decode())]
        repo = self.home/'repo'
        (repo/'.git').mkdir(parents=True)
        project = self.post('project-add', path=str(repo), name='Test')
        initial = self.post('claude-preview', target='claude', project=project['id'], files=export(self.text))
        self.post('install', draft=initial['draft'], candidate='0', reviewDigest=initial['candidates'][0]['treeDigest'])
        self.post('discard', draft=initial['draft'])
        root = repo/'.claude/skills'
        synced = root/'synced/fixture-id/fixture'
        synced.mkdir(parents=True)
        (synced/'SKILL.md').write_bytes(self.text.encode())
        self.catalog.refresh()
        row, = (item for item in self.catalog.rows if not item.get('readOnly'))
        update = self.post('claude-preview', refresh=row['id'], files=export(self.text+' Updated.'))
        preview = self.post('workbench', op='update-prepare', id=update['id'], resolutions={})
        self.assertEqual(preview['project']['id'], project['id'])
        draft = self.manager.drafts[preview['draft']]
        self.assertEqual(draft['project_path'], str(repo))
        self.assertEqual(draft['target_agent'], 'claude')
        replacement = dict(draft=preview['draft'], candidate='0')
        review = self.post('comparison', **replacement)
        self.post('replace', **replacement, fingerprint=review['fingerprint'])
        self.assertEqual((root/'fixture/SKILL.md').read_bytes(), (self.text+' Updated.').encode())
        self.assertEqual((synced/'SKILL.md').read_bytes(), self.text.encode())

    def test_claude_export_import_and_refresh_are_both_reviewed(self):
        import base64
        def export(text):
            return [dict(name='SKILL.md', data=base64.b64encode(text.encode()).decode())]
        initial = self.post('claude-preview', files=export(self.text))
        self.assertFalse((self.root/'fixture').exists())
        candidate, = initial['candidates']
        self.post('install', draft=initial['draft'], candidate='0', reviewDigest=candidate['treeDigest'])
        self.post('discard', draft=initial['draft'])
        source = self.root/'fixture/SKILL.md'
        self.assertEqual(source.read_text(encoding='utf-8'), self.text)
        self.assertEqual(self.post('workbench',op='provenance',id='fixture')['upstream']['type'], 'claude-export')
        self.assertEqual(self.request('/api/claude-preview',dict(refresh='fixture',files=export(
            self.text.replace('name: fixture','name: different'))))[0], 400)
        self.assertFalse(self.manager.drafts)
        update = self.post('claude-preview', refresh='fixture', files=export(self.text+' Updated.'))
        self.assertFalse(self.manager.drafts)
        self.assertEqual(update['sourceType'], 'claude-export')
        self.assertEqual(source.read_text(encoding='utf-8'), self.text)
        preview = self.post('workbench', op='update-prepare', id=update['id'], resolutions={})
        replacement = dict(draft=preview['draft'], candidate='0')
        self.assertEqual(self.request('/api/replace',replacement)[0], 400)
        review = self.post('comparison', **replacement)
        self.post('replace', **replacement, fingerprint=review['fingerprint'])
        self.assertEqual(source.read_text(encoding='utf-8'), self.text+' Updated.')
        self.assertEqual(next((self.manager.state/'archive').glob('*/skill/SKILL.md')).read_bytes(),
                         self.text.encode())

    def job(self, action, **data):
        key=self.post(action,**data)['job']
        for _ in range(200):
            result=json.loads(self.request('/api/jobs/'+key)[1])
            if result['status']!='running':break
            time.sleep(.01)
        self.assertEqual(result['status'],'complete',result)
        return result['result']

    def test_draft_edit_replace_reopen_and_packages(self):
        draft=self.job('import',content=self.text)
        key=dict(draft=draft['draft'],candidate='0')
        self.assertEqual(self.post('draft-file',**key,file='SKILL.md')['content'],self.text)
        edit=dict(**key,original=self.text,content=self.text+' Edited.')
        self.assertTrue(self.post('draft-validate',**edit)['valid'])
        self.post('draft-edit',**edit)
        self.assertIn('Edited',self.post('draft-revision',**key)['diff'])
        saved=self.post('draft-save',**key)['saved']
        self.assertTrue(self.post('saved-drafts')['drafts'])
        self.post('draft-resume',**key)
        self.post('install',**key)
        new=self.post('draft-reopen',id=saved)
        replacement=dict(draft=new['draft'],candidate='0')
        review=self.post('comparison',**replacement)
        self.post('replace',**replacement,fingerprint=review['fingerprint'])
        self.post('draft-delete',id=saved)
        export=self.post('package-export',ids=['fixture'])['export']
        package=self.manager.package_exports[export]
        self.assertTrue(self.post('package-preview',data=package['data'])['package'])
        self.assertTrue(Path(self.post('package-save',export=export)['path']).is_file())
        self.post('duplicate-preview',id='fixture',name='different',target='cursor')
        self.post('multi-copy-preview',id='fixture',targets=['claude','cursor'])
        self.post('copy-comparison',left='fixture',right='fixture')
        self.post('copy-preview',id='fixture',target='claude')
        self.job('library-health')

    def test_collections_preferences_and_feedback(self):
        collection=json.loads(self.request('/api/collections')[1])[0]
        name=collection['skills'][0]['name']
        preview=self.post('collection-preview',collection=collection['id'],names=[name])
        self.post('discard',draft=preview['draft'])
        self.post('collection-save',collection=collection['id'])
        self.post('recommendation-choice',agent='codex',status='saved',skill=collection['id']+':'+name)
        self.post('feedback-preview',kind='Idea',title='Feature',message='Test this')
        self.post('preferences',theme='light')
        self.assertEqual(json.loads(self.request('/api/preferences')[1])['theme'],'light')
        self.post('workbench',op='overview')
        self.post('workbench',op='search',query={'text':'test'})
        self.post('exit-poll')
        self.post('exit-finish')
        self.post('update-prepare')
        self.post('update-resume')
        with patch.dict('os.environ',SKILL_DESK_TEST_MODE='1',SKILL_DESK_NATIVE_TEST_REPORT=str(self.home/'native')):
            self.post('native-test-report',passed=True)
            self.assertTrue(json.loads((self.home/'native').read_bytes())['passed'])

    def test_agent_and_history_routes_with_fake_providers(self):
        app.AUTHOR.label='Codex'
        app.AUTHOR.select.return_value={'name':'codex'}
        app.AUTHOR.test_connection.return_value={'connectionTest':True}
        app.AUTHOR.return_value={'skill_md':self.text}
        self.post('provider',provider='codex')
        self.job('provider-test')
        self.job('create',brief='Create a fixture')
        with patch('skilldesk.providers.executable',return_value='fixture'),patch('skilldesk.opencode_support.models',return_value=[]):
            self.job('provider-models')
        with patch.object(app,'diagnostic_report',return_value={'version':'test'}):
            self.post('diagnostics')
        with patch.object(self.manager,'revise_draft',return_value={'draft':'fixture'}):
            self.job('draft-revise',draft='fixture',candidate='0',instruction='Review')
        with patch.object(app.Recommendations,'preview',return_value={'excerpts':[]}):
            self.job('usage-deep-preview',target='codex')
            self.post('usage-preview',target='codex')
        self.post('usage-discard')
        with patch.object(app.Recommendations,'prepare',return_value={}),patch.object(app.Recommendations,'run',return_value={'summary':'Review'}):
            self.job('recommend')
        job=next(iter(self.manager.jobs))
        self.post('job-cancel',job=job)
        self.assertEqual(self.request('/api/descriptions',dict(action='start'))[0],400)
        with patch.object(app.Descriptions,'control',return_value={'running':True}):
            self.assertTrue(self.post('descriptions',action='start')['running'])

    def test_nearby_routes_with_synthetic_transport(self):
        from unittest.mock import Mock
        import base64
        fake=Mock(active=False)
        self.manager.nearby=fake
        fake.start.return_value={'active':True}
        fake.stop.return_value={'active':False}
        peer=fake.current.return_value
        for call in (peer.probe,peer.decide,peer.send):call.return_value={'ok':True}
        self.post('nearby-start',mode='receive')
        self.post('nearby-status')
        self.post('nearby-probe',address='127.0.0.1')
        self.post('nearby-decide',accept=True,id='fixture')
        self.manager.package_exports={'test':{'data':'fixture'}}
        self.post('nearby-send',export='test',peer='local',confirmed=True)
        peer.received=base64.b64decode(app.bundled_collections.package(app.PROJECT,'ai-hero')['data'])
        self.post('nearby-preview')
        self.post('nearby-stop')
        peer.probe.assert_called_once_with('127.0.0.1')

    def test_linked_instructions_cannot_disclose_outside_files(self):
        folder = self.root/'writing-for-agents'
        folder.mkdir()
        file = folder/'SKILL.md'
        file.write_text(self.text, encoding='utf-8')
        self.catalog.refresh(False)
        self.assertEqual(self.request('/instructions/writing-for-agents')[0], 200)
        private = self.home/'private.md'
        private.write_text(self.text.replace('Verify', 'PRIVATE_MARKER'), encoding='utf-8')
        file.unlink()
        file.symlink_to(private)
        with self.subTest('stale instruction link'):
            self.assertEqual(self.request('/instructions/writing-for-agents')[0], 404)
        with self.subTest('installed list'):
            self.assertNotIn(b'PRIVATE_MARKER', self.request('/api/manage')[1])
        file.unlink()
        file.write_text(self.text, encoding='utf-8')
        references = folder/'references'
        references.mkdir()
        (references/'skill-mechanics.md').symlink_to(private)
        app.AUTHOR.label = 'Fixture'
        app.AUTHOR.return_value = {'skill_md':self.text}
        self.job('create', brief='Write a test skill')
        self.assertNotIn('PRIVATE_MARKER', app.AUTHOR.call_args.args[0])
        self.assertIn(self.text, app.AUTHOR.call_args.args[0])

    def test_context_edit_requires_unchanged_installed_copy(self):
        folder = self.root/'fixture'
        folder.mkdir()
        file = folder/'SKILL.md'
        file.write_text(self.text, encoding='utf-8')
        self.catalog.refresh(False)
        data = dict(op='edit-installed', id='fixture', path=str(self.home/'other'))
        preview = self.post('workbench', **data)
        self.assertEqual(preview['destination'], str(self.root))
        key = dict(draft=preview['draft'], candidate='0')
        self.post('draft-edit', **key, original=self.text, content=self.text+' Shortened.')
        self.assertEqual(file.read_text(encoding='utf-8'), self.text)
        saved = self.post('draft-save', **key)['saved']
        reopened = self.post('draft-reopen', id=saved)
        file.write_text(self.text+' Changed externally.', encoding='utf-8')
        self.assertEqual(self.request('/api/comparison', key)[0], 400)
        self.assertEqual(self.request('/api/comparison', dict(key,draft=reopened['draft']))[0], 400)
        self.assertTrue(file.read_text(encoding='utf-8').endswith('Changed externally.'))
