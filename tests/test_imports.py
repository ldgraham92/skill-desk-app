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
