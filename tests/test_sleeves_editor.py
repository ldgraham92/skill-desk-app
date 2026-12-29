"""Drive the editor through the real service with a temporary home and no agents."""
import json
from pathlib import Path

import test_http
from skilldesk.experience import tree_digest
from skilldesk.management import Manager, metadata


class EditorTests(test_http.HttpFixture):
    post = test_http.HttpTests.post

    def make_skill(self, root=None):
        folder = (root or self.root) / 'motion-rules'
        folder.mkdir(parents=True)
        text = ('\ufeff---\r\nname: motion-rules # Keep this\r\ndescription: >-\r\n  Inspect transitions\r\n'
                '  on screen.\r\ndisable-model-invocation: true\r\nmetadata:\r\n  category: motion\r\n'
                '---\r\n\r\n# Timing\r\n\r\nSee [examples](guide.md).\r\n')
        (folder / 'SKILL.md').write_bytes(text.encode('utf-8'))
        (folder / 'guide.md').write_bytes(b'Reference material.')
        (folder / 'data.bin').write_bytes(b'\x00\x01\xff')
        self.catalog.refresh(generate=False)
        return folder

    def operation(self, op, **payload):
        return self.post('workbench', op='editor-' + op, **payload)

    def reject(self, op, hint, **payload):
        status, body = self.request('/api/workbench', dict(payload, op='editor-' + op))
        self.assertEqual(status, 400, body)
        self.assertIn(hint, json.loads(body)['error'])

    def test_edit_preserves_files_yaml_line_endings_and_tracked_source(self):
        folder = self.make_skill()
        original = (folder / 'SKILL.md').read_bytes()
        self.manager.registry[str(folder)] = dict(kind='Repo Installed', source='test repo', pin='keep')
        fields = self.operation('open', id='motion-rules', mode='edit')
        self.assertEqual(fields['description'], 'Inspect transitions on screen.')
        self.assertEqual(fields['body'], '\n# Timing\n\nSee [examples](guide.md).\n')
        self.reject('preview', 'no changes', **fields)
        fields['description'] = 'Review: "Motion" in cafés.\nVerify contrast.'
        fields['body'] += 'Check reduced motion.\n'
        review = self.operation('preview', **fields)
        self.assertIn('+Check reduced motion.', review['diff'])
        self.assertEqual(review['review']['changed'], ['SKILL.md'])
        self.assertEqual(tree_digest(folder), fields['expected'])
        key = dict(draft=review['draft'], candidate='0', reviewDigest=review['candidates'][0]['treeDigest'])
        self.assertEqual(self.request('/api/install', key)[0], 400)
        self.assertEqual(self.request('/api/replace', dict(key, fingerprint='stale'))[0], 400)
        result = self.post('replace', **key, fingerprint=review['review']['fingerprint'])
        self.assertEqual((Path(result['previousCopy']) / 'SKILL.md').read_bytes(), original)
        updated = (folder / 'SKILL.md').read_bytes()
        self.assertTrue(updated.startswith(b'\xef\xbb\xbf---\r\nname: motion-rules # Keep this\r\n'))
        self.assertNotIn(b'\n', updated.replace(b'\r\n', b''))
        meta = metadata(updated.decode('utf-8'))
        self.assertEqual(meta['description'], fields['description'])
        self.assertTrue(meta['disable-model-invocation'])
        self.assertEqual(meta['metadata'], {'category': 'motion'})
        self.assertEqual((folder / 'data.bin').read_bytes(), b'\x00\x01\xff')
        self.assertEqual(self.manager.registry[str(folder)]['pin'], 'keep')
        self.assertEqual(self.manager.registry[str(folder)]['kind'], 'Repo Installed')

    def test_synced_skill_cannot_be_modified_and_copy_is_independent(self):
        claude = self.home / '.claude/skills'
        self.catalog.roots.append(claude)
        folder = self.make_skill(claude / 'synced/account-id')
        before = tree_digest(folder)
        key, = self.catalog.files
        self.reject('open', 'read-only', id=key, mode='edit')
        fields = self.operation('open', id=key, mode='copy')
        self.assertEqual(fields['target'], 'claude')
        self.assertEqual(fields['name'], 'motion-rules-copy')
        self.reject('preview', 'different name', **dict(fields, name='motion-rules'))
        self.reject('preview', 'read-only', **dict(fields, mode='edit', name='motion-rules'))
        fields['body'] = 'Custom variant.'
        review = self.operation('preview', **fields)
        self.assertIn('+Custom variant.', review['diff'])
        self.assertNotIn('account-id', review['source'])
        self.post('install', draft=review['draft'], candidate='0', reviewDigest=review['candidates'][0]['treeDigest'])
        duplicate = claude / fields['name']
        self.assertIn(b'Custom variant.', (duplicate / 'SKILL.md').read_bytes())
        self.assertEqual((duplicate / 'guide.md').read_bytes(), (folder / 'guide.md').read_bytes())
        self.assertEqual(tree_digest(folder), before)
        self.reject('preview', 'already exists', **fields)

    def test_stale_source_before_or_after_review_never_overwrites(self):
        folder = self.make_skill()
        fields = self.operation('open', id='motion-rules', mode='edit')
        fields['body'] = 'Revised text.'
        self.reject('preview', 'installed name', **dict(fields, name='renamed'))
        self.reject('preview', 'installed name', **dict(fields, target='cursor'))
        self.reject('preview', 'Missing', **dict(fields, body='See [missing](other.md).'))
        self.assertFalse(self.manager.drafts)
        review = self.operation('preview', **fields)
        (folder / 'guide.md').write_bytes(b'An outside edit.')
        self.reject('preview', 'source changed', **fields)
        status, _ = self.request('/api/replace', dict(draft=review['draft'], candidate='0',
                                                     fingerprint=review['review']['fingerprint']))
        self.assertEqual(status, 400)
        self.assertEqual((folder / 'guide.md').read_bytes(), b'An outside edit.')
        self.assertNotIn(b'Revised text.', (folder / 'SKILL.md').read_bytes())

    def test_new_skill_review_validates_metadata_and_checks_late_collision(self):
        fields = self.operation('open', mode='new')
        fields.update(name='new-skill', description='A sample.', target='cursor', body='Follow these steps.')
        self.reject('preview', 'Name', **dict(fields, name='../../escape'))
        self.reject('preview', 'destination', **dict(fields, target=str(self.home)))
        self.reject('preview', 'instructions', **dict(fields, body=' '))
        self.reject('preview', '200 KB', **dict(fields, body='é' * 100001))
        expected = self.home / '.cursor/skills/new-skill'
        review = self.operation('preview', **fields)
        self.assertFalse(expected.exists())
        expected.mkdir(parents=True)
        (expected / 'SKILL.md').write_bytes(b'Local change')
        self.assertEqual(self.request('/api/install', dict(draft=review['draft'], candidate='0'))[0], 400)
        self.assertEqual((expected / 'SKILL.md').read_bytes(), b'Local change')
        review = self.operation('preview', **dict(fields, name='one-more-skill'))
        self.post('install', draft=review['draft'], candidate='0', reviewDigest=review['candidates'][0]['treeDigest'])
        self.assertIn(b'Follow these steps.', (expected.parent / 'one-more-skill/SKILL.md').read_bytes())

    def test_autosaves_are_independent_private_and_survive_restart(self):
        folder = self.make_skill()
        before = tree_digest(folder)
        edit = self.operation('open', id='motion-rules', mode='edit')
        edit.update(description='', body='Unfinished', cover=2)
        self.operation('save', **edit)
        self.operation('save', **dict(edit, body='Further edits'))
        copy = self.operation('open', id='motion-rules', mode='copy')
        self.operation('save', **copy)
        self.assertEqual(len(self.operation('drafts')['drafts']), 2)
        self.reject('save', 'cover', **dict(edit, cover=99))
        self.assertFalse(self.manager.drafts)
        restarted = Manager(self.root, None, self.manager.state)
        self.addCleanup(restarted.temporary.cleanup)
        previous = self.server, self.port, self.token
        try:
            with self.start_server(restarted):
                reopened = self.operation('open', id='motion-rules', mode='edit')['saved']
                self.assertEqual(reopened['body'], 'Further edits')
                self.assertEqual(reopened['cover'], 2)
                self.assertEqual(reopened['description'], '')
                self.operation('delete', id='motion-rules', mode='edit')
                remaining, = self.operation('drafts')['drafts']
                self.assertEqual(remaining['mode'], 'copy')
        finally:
            self.server, self.port, self.token = previous
        self.assertEqual(tree_digest(folder), before)

    def test_edit_of_project_skill_only_changes_that_project(self):
        repo = self.home / 'repository'
        (repo / '.git').mkdir(parents=True)
        self.post('project-add', path=str(repo), name='Test')
        personal = self.make_skill()
        before = tree_digest(personal)
        project = self.make_skill(repo / '.cursor/skills')
        key, = [k for k, path in self.catalog.files.items() if Path(path).parent == project]
        edit = self.operation('open', id=key, mode='edit')
        self.assertEqual(edit['target'], 'cursor')
        review = self.operation('preview', **dict(edit, body='For this project only.'))
        self.assertEqual(Path(review['review']['destination']), project)
        self.post('replace', draft=review['draft'], candidate='0', fingerprint=review['review']['fingerprint'],
                  reviewDigest=review['candidates'][0]['treeDigest'])
        self.assertIn(b'For this project only.', (project / 'SKILL.md').read_bytes())
        self.assertEqual(tree_digest(personal), before)

    def test_ambiguous_metadata_and_linked_files_are_preserved(self):
        folder = self.make_skill()
        text = b'---\nname: motion-rules\ndescription: One\ndescription: Two\n---\nA body.'
        (folder / 'SKILL.md').write_bytes(text)
        fields = self.operation('open', id='motion-rules', mode='edit')
        self.reject('preview', 'ambiguous', **dict(fields, description='Updated'))
        outside = self.home / 'outside'
        outside.write_bytes(b'Private')
        (folder / 'linked').symlink_to(outside)
        self.reject('preview', 'links', **dict(fields, body='Another version.'))
        self.assertEqual(outside.read_bytes(), b'Private')
        self.assertEqual((folder / 'SKILL.md').read_bytes(), text)
        self.assertFalse(self.manager.drafts)
