import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'src'))
from skilldesk.skill_desk import Catalog, discovery_roots

class DiscoveryTests(unittest.TestCase):
    def test_claude_synced_exact_layout_stable_ids_and_read_only(self):
        from skilldesk.management import Manager
        from skilldesk.skill_desk import scan
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp).resolve()
            claude = home/'.claude/skills'
            normal = home/'.agents/skills'
            def write(folder, name='motion-rules'):
                folder.mkdir(parents=True)
                (folder/'SKILL.md').write_bytes(f'---\nname: {name}\ndescription: Test\n---\nOriginal'.encode())
            write(claude/'motion-rules')
            for group in ('long-account-id', 'second'):
                write(claude/'synced'/group/'motion-rules')
            write(claude/'synced/long-account-id/motion-rules/examples/nested', 'example')
            write(claude/'synced/one-level', 'too-shallow')
            write(claude/'ordinary/nested', 'too-deep')
            write(normal/'synced/fake/account', 'wrong-root')
            if os.name != 'nt':
                (claude/'synced/alias').symlink_to(claude/'synced/second', target_is_directory=True)
                (claude/'synced/second/alias').symlink_to(claude/'motion-rules', target_is_directory=True)
            self.assertEqual(len(scan(claude)[0]), 3)
            catalog = Catalog(normal, home/'cache.json', roots=[claude])
            catalog.refresh()
            self.assertEqual(len(catalog.rows), 3)
            self.assertEqual(len(catalog.files), 3)
            rows = [r for r in catalog.rows if r.get('readOnly')]
            self.assertEqual(len(rows), 2)
            self.assertTrue(all(r['harnesses']==['claude'] and not r['managed'] for r in rows))
            self.assertNotIn('long-account-id', str([r['id'] for r in rows]))
            self.assertTrue(all('examples' not in v for v in catalog.files.values()))
            original = dict(catalog.files)
            catalog.refresh()
            self.assertEqual(original, catalog.files)
            manager = Manager(normal, None, home/'state')
            self.addCleanup(manager.temporary.cleanup)
            write(claude/'synced/new-group/new-skill', 'new-skill')
            self.assertTrue(manager.conflict('new-skill', claude, [claude]))
            self.assertFalse(manager.conflict('example', claude, [claude]))
            self.assertFalse(manager.conflict('new-skill', normal, [normal]))
            if os.name != 'nt':
                (normal/'motion-rules').symlink_to(claude/'synced/new-group/new-skill', target_is_directory=True)
                write(claude/'synced/new-group/motion-rules')
                catalog.refresh()
                self.assertEqual(len(catalog.files), 5)
                with_alias = {s['id'] for s in catalog.rows}
                (normal/'motion-rules').unlink()
                catalog.refresh()
                self.assertEqual(with_alias, {s['id'] for s in catalog.rows})

    @unittest.skipIf(os.name == 'nt', 'Creating directory symlinks requires Windows privileges')
    def test_resolved_library_alias_does_not_lose_sync_boundary(self):
        from skilldesk.agents import in_claude_sync
        from skilldesk.skill_desk import codex_roots, scan
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {}, clear=True):
            home = Path(tmp).resolve()
            with patch.object(Path, 'home', return_value=home):
                linked = home/'libraries/personal'
                skill = linked/'synced/group/linked-copy'
                skill.mkdir(parents=True)
                (skill/'SKILL.md').write_bytes(b'---\nname: linked-copy\ndescription: Test\n---\nText')
                (home/'.claude').mkdir()
                (home/'.claude/skills').symlink_to(linked, target_is_directory=True)
                (home/'.codex').mkdir()
                (home/'.codex/skills').symlink_to(home/'.agents/skills', target_is_directory=True)
                self.assertIn(linked, discovery_roots())
                self.assertNotIn(linked, codex_roots())
                self.assertTrue(in_claude_sync(skill))
                self.assertTrue(scan(linked)[0][0]['readOnly'])

    def test_new_agent_roots_and_compatibility(self):
        from skilldesk.agents import personal_root, compatible_agents
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ,{},clear=True):
            home=Path(tmp).resolve()
            self.assertEqual(personal_root('opencode',home),home/'.config/opencode/skills')
            self.assertEqual(personal_root('cursor',home),home/'.cursor/skills')
            roots=discovery_roots(home)
            self.assertEqual(len(roots),5)
            for agent in ('opencode','cursor'):
                root=personal_root(agent,home);folder=root/'example';folder.mkdir(parents=True)
                (folder/'SKILL.md').write_text('---\nname: example\ndescription: Test skill\n---\nInstructions.')
                self.assertEqual(compatible_agents(root),[agent])
            catalog=Catalog(roots[0],home/'cache.json',roots=roots);catalog.refresh(generate=False)
            self.assertEqual(len(catalog.rows),2)
            self.assertEqual({r['harnesses'][0] for r in catalog.rows},{'opencode','cursor'})
    def test_default_catalog_reads_all_personal_libraries(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {}, clear=True), patch('skilldesk.skill_desk.Path.home', side_effect=RuntimeError('No home available')):
            home = Path(tmp)
            for relative in ('.agents/skills', '.codex/skills', '.claude/skills'):
                folder = home/relative/'same-name'; folder.mkdir(parents=True)
                (folder/'SKILL.md').write_text('---\nname: same-name\ndescription: A test skill\n---\nInstructions.', encoding='utf-8')
            roots = discovery_roots(home)
            catalog = Catalog(roots[0], home/'cache.json', roots=roots)
            catalog.refresh(generate=False)
            self.assertEqual(len(catalog.rows), 3)
            self.assertEqual(len(catalog.files), 3)
            self.assertEqual(len(set(r['id'] for r in catalog.rows)), 3)
            self.assertTrue(any(r['prompt'].startswith('/') for r in catalog.rows))

    def test_environment_overrides_and_missing_libraries(self):
        with tempfile.TemporaryDirectory() as tmp:
            home=Path(tmp).resolve()
            with patch.dict(os.environ, {'CODEX_HOME':str(home/'custom-codex'), 'CLAUDE_CONFIG_DIR':str(home/'custom-claude')}, clear=True):
                roots=discovery_roots(home)
            self.assertIn(home/'custom-codex/skills', roots)
            self.assertIn(home/'custom-claude/skills', roots)
            roots[0].mkdir(parents=True)
            catalog=Catalog(roots[0],home/'cache.json',roots=roots)
            catalog.refresh(generate=False)
            self.assertEqual(catalog.errors, [])

    def test_linked_skills_are_not_duplicated(self):
        with tempfile.TemporaryDirectory() as tmp:
            home=Path(tmp).resolve(); first=home/'first'; second=home/'second'
            folder=first/'example';folder.mkdir(parents=True);second.mkdir()
            (folder/'SKILL.md').write_text('---\nname: example\ndescription: A test skill\n---\nInstructions.')
            (second/'example').symlink_to(folder,target_is_directory=True)
            catalog=Catalog(first,home/'cache.json',roots=[first,second])
            catalog.refresh(generate=False)
            self.assertEqual(len(catalog.rows),1)

    def test_availability_tracks_separate_same_named_copies(self):
        with tempfile.TemporaryDirectory() as tmp:
            home=Path(tmp).resolve(); roots=[home/'.codex/skills',home/'.claude/skills']
            for root in roots:
                folder=root/'example';folder.mkdir(parents=True)
                (folder/'SKILL.md').write_text('---\nname: example\ndescription: Test\n---\nInstructions.')
            catalog=Catalog(roots[0],home/'cache.json',roots=roots);catalog.refresh(generate=False)
            self.assertEqual(len(catalog.rows),2)
            self.assertTrue(all(row['installedHarnesses']==['claude','codex','cursor','opencode'] for row in catalog.rows))
            self.assertEqual(catalog.rows[0]['harnesses'],['codex','cursor'])
            self.assertEqual(catalog.rows[1]['harnesses'],['claude','cursor','opencode'])

    def test_cross_harness_preview_preserves_files_and_rechecks_conflicts(self):
        from skilldesk.management import Manager
        with tempfile.TemporaryDirectory() as tmp:
            home=Path(tmp).resolve();root=home/'.codex/skills';source=root/'example';source.mkdir(parents=True)
            (source/'SKILL.md').write_text('---\nname: example\ndescription: Test\n---\nRead [reference](reference.md).')
            (source/'reference.md').write_text('Preserve this reference.')
            target=home/'.claude/skills'
            manager=Manager(root,lambda *_:None,state=home/'state')
            draft=manager.stage([source],'Harness Copy','Test source',target_root=target,conflict_roots=[target])
            self.assertFalse(draft['candidates'][0]['conflict'])
            payload={'draft':draft['draft'],'candidate':'0'}
            manager.install(payload)
            self.assertEqual((target/'example/reference.md').read_text(),'Preserve this reference.')
            self.assertTrue((source/'SKILL.md').exists())
            self.assertTrue(manager.install(payload)['alreadyInstalled'])
            self.assertEqual(manager.registry[str(target/'example')]['kind'],'Harness Copy')
            manager.temporary.cleanup()
