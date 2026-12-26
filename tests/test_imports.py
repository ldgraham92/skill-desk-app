from unittest.mock import patch
from types import SimpleNamespace
import test_management as foundation
import unittest


class ImportTests(unittest.TestCase):
    setUp = foundation.LifecycleTests.setUp
    tearDown = foundation.LifecycleTests.tearDown

    def test_longest_ref(self):
        def checkout(repo, ref, dest, progress):
            folder = dest/'skills'/'good'
            folder.mkdir(parents=True)
            (folder/'SKILL.md').write_text(foundation.MD,encoding='utf-8')
            return 'a'*40
        refs = 'a\trefs/heads/feature\nb\trefs/tags/feature/x\n'
        with patch('skilldesk.upstream.run_process',return_value=SimpleNamespace(returncode=0,stdout=refs)), patch('skilldesk.upstream.checkout',side_effect=checkout) as fetch:
            for suffix in ('tree/feature/x/skills/good','blob/feature/x/skills/good/SKILL.md'):
                request = dict(url='https://github.com/a/b/'+suffix)
                self.manager.github(request)
                self.assertEqual(fetch.call_args.args[1], 'feature/x')
                self.manager.github(dict(request,ref='other',path='skills/good'))
                self.assertEqual(fetch.call_args.args[1],'other')

    def test_large_mixed_repository_stages_only_the_selection(self):
        def checkout(repo,ref,dest,progress):
            for i in range(36):
                folder = dest/f'test-{i}'
                folder.mkdir(parents=True)
                (folder/'SKILL.md').write_text(foundation.MD.replace('isolated-test-skill',folder.name) if i else 'invalid',encoding='utf-8')
            return 'a'*40
        with patch('skilldesk.upstream.checkout',side_effect=checkout):
            data=dict(url='https://github.com/a/b')
            review=self.manager.github(data)
            self.assertFalse(self.manager.drafts)
            self.assertEqual(len(review['choices']),35)
            self.assertIn('frontmatter',review['invalid'][0]['error'])
            prepared=self.manager.github(dict(data,selection=['test-34'],revision=review['revision']))
            self.assertEqual([c['name'] for c in prepared['candidates']],['test-34'])

    def test_opencode_stops_at_skill_boundaries(self):
        root = self.base/'.opencode/skills'
        nested = root/'example/examples/inner'
        nested.mkdir(parents=True)
        (nested/'SKILL.md').write_text(foundation.MD.replace('isolated-test-skill','inner'),encoding='utf-8')
        self.assertTrue(self.manager.conflict('inner',root,[root]))
        (root/'example/SKILL.md').write_text(foundation.MD,encoding='utf-8')
        self.assertFalse(self.manager.conflict('inner',root,[root]))

    def test_opencode_v2_creation_and_copy(self):
        from skilldesk.management import metadata
        with patch('skilldesk.providers.executable',return_value='/fixture/opencode'),patch('skilldesk.opencode_support.run_process',return_value=SimpleNamespace(stdout='2.1.0',returncode=0)):
            preview=self.manager.create(dict(brief='Create',target='opencode',explicit=True))
            item=preview['candidates'][0]
            self.assertFalse(metadata(item['content'])['metadata']['opencode/autoinvoke'])
            source=self.manager.drafts[preview['draft']]['paths']['0']
            path=source/'SKILL.md'
            path.write_bytes(foundation.MD.encode())
            copy=self.manager.stage([source],'Harness Copy','Test',self.base/'.opencode/skills')
            self.assertIn('opencode/autoinvoke: false',copy['candidates'][0]['content'])
            self.assertEqual(path.read_bytes(),foundation.MD.encode())
