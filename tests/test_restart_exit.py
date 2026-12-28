"""The native close handshake must still work after a reviewed settings restore."""
import json

from test_http import HttpFixture


class RestartExitTests(HttpFixture):
    def post(self, action, **data):
        status, body = self.request('/api/' + action, data)
        self.assertEqual(status, 200, body)
        return json.loads(body)

    def test_restored_settings_allow_close_without_reopening_mutations(self):
        settings = self.manager.state / 'preferences.json'
        settings.write_text('{"theme":"light"}', encoding='utf-8')
        export = self.post('workbench', op='backup-export', ids=[], settings=True)
        settings.write_text('{"theme":"dark"}', encoding='utf-8')
        preview = self.post('workbench', op='backup-preview', data=export['data'])
        index = next(i for i, item in enumerate(preview['objects'])
                     if item['destination'] == str(settings))
        restored = self.post('workbench', op='backup-restore', id=preview['id'],
                             selections=[dict(index=index, replace=True)])
        self.assertTrue(restored['restartRequired'])
        self.assertEqual(self.request('/api/preferences', {'theme': 'dark'})[0], 400)
        self.assertEqual(self.post('exit-review'), dict(running=False, drafts=0))
        self.assertTrue(self.post('exit-choice', choice='stay')['stay'])
        self.assertEqual(self.post('exit-poll')['decision'], 'stay')
        self.assertTrue(self.post('exit-finish')['ready'])
        self.assertEqual(self.post('exit-poll')['decision'], 'continue')
        self.assertEqual(self.request('/api/import', {'mode': 'markdown'})[0], 400)
        self.assertEqual(json.loads(settings.read_text(encoding='utf-8'))['theme'], 'light')
