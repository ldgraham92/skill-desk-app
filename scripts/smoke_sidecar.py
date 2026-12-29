"""Exercise the shipped executable with isolated state, no AI calls or real skills."""
import base64
import json
import os
from pathlib import Path
import queue
import re
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import psutil
ROOT = Path(__file__).resolve().parent.parent
VERSION = json.loads((ROOT/'package.json').read_text())['version']

def main():
    binary = ROOT/'dist'/('skilldesk-service.exe' if sys.platform == 'win32' else 'skilldesk-service')
    with tempfile.TemporaryDirectory(prefix='skilldesk-smoke-') as tmp:
        root = Path(tmp)/'skills'; root.mkdir()
        env = dict(os.environ, SKILL_DESK_HOME=str(Path(tmp)/'state'))
        start = time.monotonic()
        process = subprocess.Popen([str(binary),'--desktop','--port','0','--no-author','--root',str(root)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding='utf-8', env=env)
        lines = queue.Queue()
        def read():
            for line in process.stdout: lines.put(line)
        threading.Thread(target=read, daemon=True).start()
        children = []
        try:
            url = None
            for _ in range(60):
                if process.poll() is not None: raise AssertionError(process.stderr.read())
                try: line = lines.get(timeout=1)
                except queue.Empty: continue
                if line.startswith('Skill-Desk: '): url=line.split(': ',1)[1].strip(); break
            assert url, 'Service did not start'
            ready_elapsed = time.monotonic()-start
            def get(path):
                with urllib.request.urlopen(url+path, timeout=5) as response: return response.read()
            page=get('/')
            assert b'/manage.js' in page and b'/experience.js' in page and b'/onboarding.js' in page
            for asset in ['/library.js','/experience.js','/workspace.js','/onboarding.js','/workbench.js','/maintenance.js','/walkthrough/library.png','/walkthrough/first-step.png',
                          '/sleeves.js','/sleeves.css','/sleeve-editor.css','/sleeve-editor.js','/sleeve-icons.js',
                          '/sleeve-covers.js','/sleeve-covers.css','/sleeves.webp','/inter-latin.woff2']:
                assert get(asset), asset
            assert json.loads(get('/api/release'))['version']==VERSION
            assert len(json.loads(get('/api/collections')))==2
            token=json.loads(re.search(rb'window.skillDeskToken=(.*?);',page).group(1))
            request=urllib.request.Request(url+'/api/preferences', data=json.dumps({'saved':['smoke-test']}).encode(), headers={'Content-Type':'application/json','Origin':url,'X-Skill-Desk-Token':token})
            with urllib.request.urlopen(request,timeout=5) as response: assert response.status==200
            assert b'window.skillDeskSaved=["smoke-test"]' in get('/')
            assert json.loads((Path(tmp)/'state/preferences.json').read_text())['saved']==['smoke-test']
            request=urllib.request.Request(url+'/api/preferences', data=json.dumps({'theme':'light'}).encode(), headers={'Content-Type':'application/json','Origin':url,'X-Skill-Desk-Token':token})
            urllib.request.urlopen(request, timeout=10).read()
            assert b'window.skillDeskTheme="light"' in get('/')
            preferences=json.loads((Path(tmp)/'state/preferences.json').read_text())
            assert preferences['saved']==['smoke-test'] and preferences['theme']=='light'

            assert json.loads(get('/api/skills'))['skills'] == []
            skill = root/'smoke-test'; skill.mkdir()
            (skill/'SKILL.md').write_text('---\nname: smoke-test\ndescription: Use to test packaging.\n---\nA caf\u00e9 test.', encoding='utf-8')
            for _ in range(50):
                snapshot=json.loads(get('/api/skills'))
                if snapshot['skills']: break
                time.sleep(.1)
            assert snapshot['skills'][0]['id']=='smoke-test', snapshot
            assert b'caf\xc3\xa9' in get('/instructions/smoke-test')
            assert b'author-provider' in get('/manage.js')
            def post(action, payload=None):
                request=urllib.request.Request(url+'/api/'+action,data=json.dumps(payload or {}).encode(),headers={'Content-Type':'application/json','Origin':url,'X-Skill-Desk-Token':token})
                with urllib.request.urlopen(request,timeout=5) as response:return json.load(response)
            exported = post('package-export', {'ids': ['smoke-test']})
            assert 'data' not in exported and exported['manifest']['skills'][0]['name']=='smoke-test'
            saved_package = Path(post('package-save', {'export': exported['export']})['path'])
            try: package_data = base64.b64encode(saved_package.read_bytes()).decode('ascii')
            finally: saved_package.unlink()
            preview = post('package-preview', {'data': package_data, 'target': 'shared'})
            assert preview['candidates'][0]['conflict']
            draft_key=dict(draft=preview['draft'],candidate='0')
            original=preview['candidates'][0]['content']
            edited=original+'\nReview this edited packaging fixture.'
            assert post('draft-validate',dict(draft_key,original=original,content=edited))['valid']
            updated=post('draft-edit',dict(draft_key,original=original,content=edited))
            assert 'edited packaging fixture' in updated['candidates'][0]['content']
            assert post('draft-file',dict(draft_key,file='SKILL.md'))['content']==edited
            assert 'edited packaging fixture' in post('draft-revision',draft_key)['diff']
            revised=post('workbench',dict(op='draft-files',**draft_key,expected=updated['candidates'][0]['treeDigest'],changes=[dict(action='add',file='notes.md',content='Packaged supporting file.')]))
            assert 'notes.md' in revised['candidates'][0]['files']
            assert post('workbench',dict(op='draft-export',draft=revised['draft'],candidate='0'))['bytes']>0
            post('discard',{'draft':revised['draft']})
            assert post('workbench',dict(op='overview'))['entries']
            assert post('workbench',dict(op='search',query={'text':'smoke'}))['results']
            saved_draft=post('draft-save',draft_key)
            assert len(post('saved-drafts')['drafts'])==1
            reopened=post('draft-reopen',{'id':saved_draft['saved']})
            assert reopened['candidates'][0]['content']==edited
            post('discard',{'draft':reopened['draft']})
            post('draft-delete',{'id':saved_draft['saved']})
            assert not post('saved-drafts')['drafts']
            post('discard', {'draft': preview['draft']})
            skill.rename(Path(tmp)/'original-skill')
            preview = post('package-preview', {'data': package_data, 'target': 'shared'})
            assert not preview['candidates'][0]['conflict']
            post('install', {'draft': preview['draft'], 'candidate': '0'})
            post('discard', {'draft': preview['draft']})
            assert (skill/'SKILL.md').read_bytes()==(Path(tmp)/'original-skill/SKILL.md').read_bytes()
            assert json.loads(get('/api/manage'))['installed'][0]['kind']=='Package Imported'
            history=json.loads(get('/api/installation-history'))
            assert history[0]['name']=='smoke-test'
            post('installation-rate',{'id':history[0]['id'],'rating':'useful','note':'Packaged service verification.'})
            assert json.loads(get('/api/installation-history'))[0]['rating']=='useful'
            undo=post('installation-undo-preview',{'id':history[0]['id']})
            undone=post('installation-undo',{'preview':undo['preview']})
            assert not skill.exists() and (Path(undone['backup'])/'SKILL.md').is_file()
            # Restore the test fixture for the remaining existing smoke checks.
            import shutil
            shutil.copytree(Path(tmp)/'original-skill',skill)
            repo=Path(tmp)/'project';repo.mkdir();(repo/'.git').mkdir()
            project=post('project-add',{'path':str(repo),'name':'Smoke project'})
            post('project-notes',{'id':project['id'],'notes':{'codex':'Test packaging','claude':'Test UI'}})
            assert json.loads(get('/api/projects'))[0]['notes']['codex']=='Test packaging'
            preview=post('collection-preview',{'collection':'ai-hero','names':['diagnosing-bugs'],'target':'codex','project':project['id']})
            post('install',{'draft':preview['draft'],'candidate':'0'});post('discard',{'draft':preview['draft']})
            assert (repo/'.agents/skills/diagnosing-bugs/SKILL.md').is_file()
            post('project-remove',{'id':project['id']})
            assert (repo/'.agents/skills/diagnosing-bugs/SKILL.md').is_file()
            report=post('feedback-preview',{'kind':'Bug','title':'Smoke test','message':'Bundled feedback route works.','screen':'Smoke test'})
            assert VERSION in report['body']
            post('preferences',{'walkthrough':1,'whatsNew':VERSION})
            assert json.loads(get('/api/preferences'))['whatsNew']==VERSION
            check=post('library-health')
            for _ in range(50):
                job=json.loads(get('/api/jobs/'+check['job']))
                if job['status']!='running': break
                time.sleep(.1)
            assert job['status']=='complete' and job['result']['libraryHealth']['checked']>=1
            print('Packaged draft editing, validation, file preview, saved recovery and health checks passed.')
            print('Shipped service package export, save, conflict check and import passed.')
            assert post('update-prepare')['ready'] is True
            blocked=urllib.request.Request(url+'/api/provider',data=b'{"provider":"codex"}',headers={'Content-Type':'application/json','Origin':url,'X-Skill-Desk-Token':token})
            try:
                urllib.request.urlopen(blocked,timeout=5)
                raise AssertionError('App update did not block new mutations')
            except urllib.error.HTTPError as error: assert error.code==400
            post('update-resume')

            children = psutil.Process(process.pid).children(recursive=True)
            print(f'Shipped service ready in {ready_elapsed:.2f}s; live file notification and UTF-8 passed.')
        finally:
            process.stdin.write('q'); process.stdin.flush()
            try: process.wait(timeout=10)
            except subprocess.TimeoutExpired: process.kill(); raise AssertionError('Service did not exit on the desktop quit signal')
        process.stdin.close()
        assert all(not c.is_running() for c in children), 'Orphaned service process'
        assert process.returncode == 0, process.returncode
        print('Desktop quit signal and child cleanup passed.')
if __name__ == '__main__': main()
