"""Security boundary regressions using only synthetic requests and temporary files."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch
from test_http import HttpFixture

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'src'))
from skilldesk import skill_desk
from skilldesk.nearby import receiver_address, Session, Nearby
from skilldesk.projects import Projects, project_destination


class SecurityBoundaryTests(HttpFixture):
    def test_legacy_demo_redirects_to_local_app_without_website_assets(self):
        for path in ('/demo', '/demo/'):
            self.assertEqual(self.request(path), (302, b''))
            self.assertEqual(self.response_headers.get_all('Location'), ['/'])

    def test_assets_use_exact_routes_and_reject_link_escape(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root/'web/walkthrough').mkdir(parents=True)
            (root/'web/manage.js').write_bytes(b'// fixture')
            (root/'private.txt').write_bytes(b'PRIVATE_SENTINEL')
            with patch.object(skill_desk, 'PROJECT', root):
                self.assertEqual(skill_desk.web_asset('/manage.js'), (b'// fixture', 'text/javascript'))
                for route in ('/../private.txt', '/walkthrough/../../private.txt', '//private.txt', str(root/'private.txt')):
                    with self.subTest(route=route), self.assertRaises(KeyError):
                        skill_desk.web_asset(route)
                (root/'web/walkthrough/library.png').symlink_to(root/'private.txt')
                with self.assertRaises(OSError): skill_desk.web_asset('/walkthrough/library.png')

    def test_http_asset_routes_reject_decoded_traversal_and_bad_host(self):
        for route in ('/%2e%2e/private.txt', '/walkthrough/%2e%2e/%2e%2e/private.txt',
                      '/walkthrough/library.png%00', '/%252e%252e/private.txt', '/etc/passwd'):
            with self.subTest(route=route):
                status, body = self.request(route)
                self.assertEqual(status, 404)
                self.assertEqual(body, self.request('/missing-resource')[1])
        self.assertEqual(self.request('/manage.js',Host='untrusted.example:12345')[0],403)

    def test_project_registration_requires_same_origin_and_control_token(self):
        repo = self.home/'selected repository'
        (repo/'.git').mkdir(parents=True)
        payload = {'path':str(repo),'name':'Synthetic repository'}
        for override in ({'Origin':'https://untrusted.example'}, {'X-Skill-Desk-Token':''},
                         {'Host':'untrusted.example:12345'}, {'Origin':'null'}):
            self.assertEqual(self.request('/api/project-add',payload,**override)[0],403)
            self.assertEqual(json.loads(self.request('/api/projects')[1]),[])
            self.assertEqual(Projects(self.manager.state).listing(),[])
        self.assertEqual(self.request('/api/project-add',payload)[0],200)
        self.assertEqual(Projects(self.manager.state).listing()[0]['path'],str(repo.resolve()))
        self.assertEqual(list(repo.iterdir()),[repo/'.git'])
        (repo/'.agents').symlink_to(self.manager.state,target_is_directory=True)
        with self.assertRaises(ValueError): project_destination(repo,'codex')

    def test_receiver_address_rejects_unbounded_and_non_string_input_before_parsing(self):
        class Untrusted:
            def __str__(self): raise AssertionError('Must not stringify arbitrary values')
        with patch('skilldesk.nearby.local_ip', side_effect=AssertionError('Must reject before IP parsing')):
            for value in ('.'*350000, ' '*350000+'127.0.0.1:1', Untrusted(), None, {}):
                with self.assertRaises(ValueError): receiver_address(value)
        for value in ('8.8.8.8:1', '127.0.0.1:0', '127.0.0.1:65536', '127.0.0.1:123456',
                      '127.0.0.1:+1', '127.0.0.1:１２', '127.0.0.1:1:2', 'example.com:80', '::1:80'):
            with self.subTest(value=value), self.assertRaises(ValueError): receiver_address(value)
        self.assertEqual(receiver_address(' 192.168.1.2:53317 '), ('192.168.1.2', 53317))
        self.assertEqual(receiver_address('127.0.0.1:1'), ('127.0.0.1', 1))

    def test_invalid_probe_does_not_open_a_connection_and_sharing_starts_inactive(self):
        session = Session.__new__(Session)
        session.connection = Mock(side_effect=AssertionError('Invalid address must not connect'))
        with self.assertRaises(ValueError): session.probe('.'*350000)
        session.connection.assert_not_called()
        with patch('skilldesk.nearby.Session') as constructor:
            nearby = Nearby()
            self.assertFalse(nearby.active)
            constructor.assert_not_called()
