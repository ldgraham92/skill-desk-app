"""Application actions for reviewed library maintenance."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import time
import uuid
from .agents import in_claude_sync
from .durable_state import StateFile,atomic_json,digest
from .experience import tree_digest
from .editor import Editor
from .library_tools import LibraryTools,quality
from .upstream import is_claude_export
from .workspace_backup import WorkspaceBackup


class Workbench:
    def __init__(self,manager,catalog,projects,recommendations):
        self.manager,self.catalog,self.projects,self.recommendations=manager,catalog,projects,recommendations
        self.library=LibraryTools(manager.state)
        self.editor = Editor(self)
        self.backup=WorkspaceBackup(manager)
        self.history=StateFile(manager.state/'history-options.json',{})
        self.history.value.setdefault('projects',[]);self.history.value.setdefault('locations',[])
        self.moves={};self.samples={}

    def entries(self):
        favorites=StateFile(self.manager.state/'preferences.json',{}).value.get('saved',[])
        with self.catalog.lock:
            return [dict(row,favorite=row['id'] in favorites,folder=str(Path(self.catalog.files[row['id']]).parent),project=self.projects.scope(row['library'])) for row in self.catalog.snapshot()['skills']]

    def entry(self,key):
        item=next((r for r in self.entries() if r['id']==key),None)
        if not item:raise ValueError('Skill is no longer in the library. Refresh and choose again.')
        return item

    def registered_roots(self):
        return {root for root in self.catalog.roots if not self.projects.scope(root)
                or root in self.projects.roots()}

    def archive(self, entry, expected):
        if entry.get('readOnly'):
            raise ValueError('Claude synced skills are read-only. Manage them in Claude.')
        folder = Path(entry['folder'])
        if folder.parent not in self.registered_roots():
            raise ValueError('Reconnect this library before removing a skill.')
        return self.manager.archive(dict(id=folder.name, fingerprint=expected), root=folder.parent)

    def sync_review(self, data):
        from .agents import native_agent
        from .library_review import compare
        source = self.entry(data.get('source'))
        targets = data.get('targets')
        if not isinstance(targets,list) or not 1 <= len(targets) <= 10 or len(set(targets)) != len(targets):
            raise ValueError('Choose up to ten distinct destination copies.')
        manager = self.manager
        reviews, staged = [], []
        try:
            for key in targets:
                target = self.entry(key)
                if target.get('readOnly'):
                    raise ValueError('Claude synced skills cannot be a sync destination.')
                folder = Path(target['folder'])
                root = folder.parent
                if (target['name'] != source['name'] or folder.name != source['name']
                        or folder.is_symlink() or root not in self.registered_roots()
                        or folder.samefile(source['folder'])):
                    raise ValueError('Choose another same-named, unlinked destination copy.')
                preview = manager.stage([Path(source['folder'])], 'Harness Copy',
                                        'Synced from '+source['folder'],root,[root])
                token = preview['draft']
                staged.append(token)
                if preview['candidates'][0]['name'] != folder.name:
                    raise ValueError('Source name changed. Review again.')
                draft = manager.drafts[token]
                draft['target_agent'] = native_agent(root)
                if target['project']: draft['project_path'] = self.projects.get(target['project'])['path']
                review = manager.comparison(dict(draft=token,candidate='0'))
                files = compare(folder,draft['paths']['0'])['fileChanges']
                if tree_digest(folder) != review['fingerprint']:
                    raise ValueError('Destination changed. Review again.')
                reviews.append(dict(review,draft=token,fileChanges=files))
            return dict(reviews=reviews)
        except Exception:
            for token in staged: manager.discard(dict(draft=token))
            raise

    def favorite(self,ids,value):
        store=StateFile(self.manager.state/'preferences.json',{})
        saved=set(store.value.get('saved',[]))
        if value:saved.update(ids)
        else:saved.difference_update(ids)
        store.save(dict(store.value,saved=sorted(saved)))

    def recommendation_choices(self):
        rows=[];entries=self.entries()
        for choice in self.manager.experience.data['choices']:
            project=next((p for p in self.projects.listing() if p['id']==choice['project']),None)
            available={e['name']:dict(name=e['name'],description=e.get('summary','')[:1200]) for e in entries if choice['agent'] in e.get('harnesses',[]) and (not e.get('project') or e['project']==choice['project'])}
            current=self.recommendations.context_digest(list(available.values()),project,choice['agent'])
            freshness='Freshness unknown for this older saved suggestion.' if not choice.get('contextDigest') else 'Inputs changed since this suggestion was saved.' if current!=choice['contextDigest'] else 'Installed skill descriptions and project notes still match the reviewed inputs.'
            rows.append(dict(choice,freshness=freshness,satisfied=choice['name'] in available))
        return rows

    def handle(self, data):
        operations = {
            'overview': self._overview,
            'search': self._search,
            'search-save': self._search_save,
            'annotate': self._annotate,
            'sync-review': self.sync_review,
            'duplicates': self._duplicates,
            'collections': self._collections,
            'quality': self._quality,
            'insight-health': self._insight_health,
            'installed-files': self._installed_files,
            'edit-installed': self._edit_installed,
            'editor-open': self.editor.open,
            'editor-save': self.editor.save,
            'editor-delete': self.editor.delete,
            'editor-drafts': self.editor.drafts,
            'editor-preview': self.editor.preview,
            'provenance': self._provenance,
            'pin': self._pin,
            'upstream-baseline': self._upstream_baseline,
            'update-check': self._update_check,
            'updates-status': self._updates_status,
            'updates-check': self._updates_check,
            'update-prepare': self._update_prepare,
            'update-discard': self._update_discard,
            'rollback-preview': self._rollback_preview,
            'storage': self._storage,
            'storage-clean': self._storage_clean,
            'recovery-preview': self._recovery_preview,
            'recovery-apply': self._recovery_apply,
            'draft-files': self._draft_files,
            'draft-replace-text': self._draft_replace_text,
            'draft-revisions': self._draft_revisions,
            'draft-restore': self._draft_restore,
            'draft-export': self._draft_export,
            'draft-template': self._draft_template,
            'draft-fork': self._draft_fork,
            'batch': self._batch,
            'batch-review': self._batch_review,
            'collection-quality': self._collection_quality,
            'collection-preview': self._collection_preview,
            'backup-export': self._backup_export,
            'backup-preview': self._backup_preview,
            'backup-map': self._backup_map,
            'backup-restore': self._backup_restore,
            'backup-discard': self._backup_discard,
            'project-reconnect-preview': self._project_reconnect_preview,
            'project-reconnect': self._project_reconnect,
            'relocate-preview': self._relocate_preview,
            'relocate': self._relocate,
            'invocations': self._invocations,
            'history-options': self._history_options,
            'recommendation-runs': self._recommendation_runs,
            'recommendation-compare': self._recommendation_compare,
            'sample-save': self._sample_save,
            'samples': self._samples,
            'sample-delete': self._sample,
            'sample-open': self._sample,
        }
        op = data.get('op')
        operation = operations.get(op) if isinstance(op, str) else None
        if operation is None:
            raise ValueError('Unknown workbench action.')
        return operation(data)

    def _overview(self, data):
        manager = self.manager
        return dict(entries=self.entries(),organization=self.library.data,recovery=manager.transactions.records(),interrupted=manager.interrupted_jobs,
                    warnings=[store.error for store in (manager.registry_store,manager.job_records,manager.experience.store,self.projects.store,self.library.store,self.history) if store.error],exclusions=self.history.value)

    def _search(self, data):
        manager = self.manager
        return self.library.search(self.entries(),data.get('query',{}),manager.registry)

    def _search_save(self, data):
        return self.library.saved_search(data)

    def _annotate(self, data):
        result=self.library.annotate(self.entry(data.get('id'))['folder'],data)
        if 'favorite' in data:self.favorite([data['id']],data['favorite'])
        return result

    def _duplicates(self, data):
        return self.library.duplicates(self.entries())

    def _collections(self, data):
        return self.library.collection_coverage(self.entries())

    def _installed_files(self, data):
        from .installed_files import preview
        return preview(self.entry(data.get('id')), data.get('path'))

    def _edit_installed(self, data):
        from .agents import native_agent
        entry = self.entry(data.get('id'))
        if entry.get('readOnly'):
            raise ValueError('Claude synced skills are read-only. Duplicate to edit a copy.')
        folder = Path(entry['folder'])
        root = folder.parent
        if root not in self.registered_roots() or folder.name != entry['name'] or folder.is_symlink():
            raise ValueError('Edit this skill in its original folder, then refresh the library.')
        expected = tree_digest(folder)
        preview = self.manager.stage([folder], 'Local edit', str(folder), root, [root])
        key = preview['draft']
        try:
            candidate = preview['candidates'][0]
            if candidate['treeDigest'] != expected or candidate['name'] != folder.name:
                raise ValueError('This folder cannot be copied exactly. Check the original files.')
            draft = self.manager.drafts[key]
            origin = self.manager.registry.get(str(folder), {})
            draft.update(editTarget=[folder.name, expected], target_agent=native_agent(root),
                         kind=origin.get('kind', 'Local edit'), source=origin.get('source', str(folder)))
            if entry['project']:
                draft['project_path'] = self.projects.get(entry['project'])['path']
            return preview
        except Exception:
            self.manager.discard(dict(draft=key))
            raise

    def _insight_health(self, data):
        """One bounded local pass for the inbox. No user-supplied paths or network checks."""
        from .library_review import health
        return health(self.entries(), self.projects.listing())

    def _quality(self, data):
        entry=self.entry(data.get('id'));return quality(entry['folder'],data.get('agents') or entry['harnesses'])

    def _provenance(self, data):
        manager = self.manager
        return manager.upstream.provenance(Path(self.entry(data.get('id'))['folder']))

    def _pin(self, data):
        manager = self.manager
        return manager.upstream.pin(Path(self.entry(data.get('id'))['folder']),data.get('revision',''))

    def _upstream_baseline(self, data):
        manager = self.manager
        entry=self.entry(data.get('id'));folder=Path(entry['folder'])
        manager.upstream.require_repository(folder)
        def establish(payload,progress):
            manager.upstream.bootstrap(folder,progress)
            return dict(workbenchResult={'id':entry['id']},workbenchType='provenance')
        return manager.job('workbench',data,establish)

    def _update_check(self, data):
        manager = self.manager
        folder=Path(self.entry(data.get('id'))['folder'])
        manager.upstream.require_repository(folder)
        return manager.job('workbench',data,lambda payload,progress:dict(workbenchResult=manager.upstream.check(folder,payload.get('revision',''),progress),workbenchType='update'))

    def _updates_status(self, data):
        manager = self.manager
        tracked = [(entry,manager.registry.get(entry['folder'],{})) for entry in self.entries()]
        tracked = [(e,r) for e,r in tracked if r.get('upstream')]
        def check_status(payload, progress):
            from .job_control import Cancelled
            rows = []
            for n,(entry,record) in enumerate(tracked,1):
                progress('checking', f"Checking {n} of {len(tracked)} · {entry['name']}")
                row = dict(id=entry['id'],name=entry['name'],folder=entry['folder'])
                try:
                    if is_claude_export(record):
                        row.update(status='New export needed', sourceType='claude-export')
                    else:
                        row['status'] = 'Pinned' if record.get('pin') else manager.upstream.check(
                            Path(entry['folder']), status_only=True)
                except Cancelled: raise
                except Exception as error: row.update(status='Failed',error=str(error))
                rows.append(row)
            return dict(workbenchType='statuses',workbenchResult=rows)
        return manager.job('workbench',data,check_status)

    def _updates_check(self, data):
        manager = self.manager
        ids=data.get('ids')
        if not isinstance(ids,list) or not 1<=len(ids)<=10:raise ValueError('Check between 1 and 10 upstream sources at a time.')
        folders=[Path(self.entry(key)['folder']) for key in ids]
        def check_many(payload,progress):
            results=[]
            for folder in folders:
                if is_claude_export(manager.registry.get(str(folder), {})):
                    results.append(dict(folder=str(folder), sourceType='claude-export',
                                        status='New export needed', error='New export needed'))
                    continue
                try:results.append(dict(folder=str(folder),review=manager.upstream.check(folder,'',progress)))
                except Exception as error:results.append(dict(folder=str(folder),error=str(error)))
            return dict(workbenchResult=results,workbenchType='updates')
        return manager.job('workbench',data,check_many)

    def _update_prepare(self, data):
        from .agents import native_agent
        from .projects import project_destination
        manager = self.manager
        with manager.lock:
            row = manager.upstream.previews.get(data.get('id'))
            if not row:
                raise ValueError('Update review expired. Check again.')
            folder = Path(row['review']['folder'])
            root = folder.parent
            if in_claude_sync(folder):
                raise ValueError('Claude synced skills are read-only.')
            if root not in self.registered_roots():
                raise ValueError('Reconnect this library before updating a skill.')
            agent = native_agent(root)
            scope = self.projects.scope(root)
            project = self.projects.get(scope) if scope else None
            if project and project_destination(project['path'], agent) != root:
                raise ValueError('Project destination changed. Review the update again.')
            result = manager.upstream.prepare(data)
            draft = manager.drafts[result['draft']]
            draft['target_agent'] = agent
            if project:
                draft['project_path'] = project['path']
                draft['presentation'] = dict(target=agent, project=project)
                result.update(target=agent, project=project)
            return result

    def _update_discard(self, data):
        manager = self.manager
        return manager.upstream.discard(data.get('id'))

    def _rollback_preview(self, data):
        manager = self.manager
        entry=self.entry(data.get('id'));folder=Path(entry['folder']);token=data.get('token')
        if entry.get('readOnly'):
            raise ValueError('Claude synced skills are read-only.')
        if not isinstance(token,str) or len(token)!=32 or any(c not in '0123456789abcdef' for c in token):raise ValueError('Invalid archive record.')
        base=manager.state/'archive'/token;record=json.loads((base/'record.json').read_text(encoding='utf-8'))
        if Path(record['root'])/record['id']!=folder:raise ValueError('Archive belongs to another destination.')
        result=manager.stage([base/'skill'],record['origin'].get('kind','Existing'),'Rollback of '+record.get('archived_at',''),folder.parent,[folder.parent])
        origin=record['origin']
        if origin.get('upstream') and origin.get('baseline'):
            draft=manager.drafts[result['draft']]
            draft['upstream']={'0':origin['upstream']}
            draft['baselines']={'0':manager.state/'baselines'/origin['baseline']}
        return result

    def _storage(self, data):
        manager = self.manager
        return manager.transactions.storage()

    def _storage_clean(self, data):
        manager = self.manager
        return manager.transactions.clean(data.get('review'))

    def _recovery_preview(self, data):
        manager = self.manager
        return manager.transactions.preview(data.get('id'))

    def _recovery_apply(self, data):
        manager = self.manager
        record=manager.transactions.recover(data.get('id'),data.get('expected'),data.get('mode'))
        if record.get('fileMode'):
            manager.restoreRestartRequired=True
            return dict(record,restartRequired=True)
        manager.registry[record['destination']]=record.get('origin',{}) if data.get('mode')=='before' else dict(kind='Existing',source='Recovered local operation')
        manager.save();self.catalog.refresh(generate=False);return record

    def _draft_files(self, data):
        manager = self.manager
        return manager.file_changes(data)

    def _draft_replace_text(self, data):
        manager = self.manager
        return manager.replace_text(data)

    def _draft_revisions(self, data):
        manager = self.manager
        return manager.folder_revisions(data)

    def _draft_restore(self, data):
        manager = self.manager
        return manager.restore_revision(data)

    def _draft_export(self, data):
        manager = self.manager
        return manager.export_draft(data)

    def _draft_template(self, data):
        manager = self.manager
        return manager.save_draft(dict(data,template=True))

    def _draft_fork(self, data):
        manager = self.manager
        from .agents import personal_root,LABELS
        target=data.get('target')
        if target not in LABELS:raise ValueError('Choose a destination agent.')
        draft,folder=manager.draft_candidate(data)
        return manager.fork_folder(draft,folder,personal_root(target),target)

    def _batch(self, data):
        ids=data.get('ids');action=data.get('action')
        if not isinstance(ids,list) or not 1<=len(ids)<=500 or len(set(ids))!=len(ids):raise ValueError('Select 1 to 500 distinct skills.')
        entries=[self.entry(key) for key in ids]
        if action=='export':
            from .skill_packages import export_package
            accepted=[];results=[]
            for entry in entries:
                try:
                    export_package([entry])
                    accepted.append(entry);results.append(dict(id=entry['id'],status='exported'))
                except Exception as error:results.append(dict(id=entry['id'],status='failed',message=str(error)))
            if not accepted:return dict(results=results)
            return dict(export_package(accepted),results=results)
        results=[]
        for entry in entries:
            try:
                if action=='favorite':
                    self.library.annotate(entry['folder'],dict(favorite=data.get('favorite',True)))
                    self.favorite([entry['id']],data.get('favorite',True))
                elif action=='archive':
                    from .management import fingerprint
                    if entry.get('readOnly'):
                        raise ValueError('Claude synced skills are read-only. Manage them in Claude.')
                    folder=Path(entry['folder'])
                    expected=data.get('fingerprints',{}).get(entry['id'])
                    if expected!=fingerprint(folder):raise ValueError('Archive selection changed. Review it again.')
                    self.archive(entry,expected)
                else:raise ValueError('Unknown batch action.')
                results.append(dict(id=entry['id'],status='done'))
            except Exception as error:results.append(dict(id=entry['id'],status='failed',message=str(error)))
        self.catalog.refresh(generate=False);return dict(results=results)

    def _batch_review(self, data):
        from .management import fingerprint
        return dict(items=[dict(self.entry(key),fingerprint=fingerprint(Path(self.entry(key)['folder']))) for key in data.get('ids',[])[:500]])

    def _collection_quality(self, data):
        entries=[e for e in self.entries() if data.get('name') in self.library.data['skills'].get(e['folder'],{}).get('collections',[])]
        return dict(collection=data.get('name'),reports=[dict(name=e['name'],location=e['folder'],**quality(e['folder'],e['harnesses'])) for e in entries])

    def _collection_preview(self, data):
        manager = self.manager
        from .agents import personal_root,LABELS
        target=data.get('target')
        if target not in LABELS:raise ValueError('Choose a supported agent.')
        entries=[e for e in self.entries() if data.get('name') in self.library.data['skills'].get(e['folder'],{}).get('collections',[])]
        if not entries:raise ValueError('Collection is empty.')
        root=personal_root(target)
        result=manager.stage([Path(e['folder']) for e in entries],'Harness Copy','Local collection '+data['name'],root,[root])
        for candidate,entry in zip(result['candidates'],entries):candidate['compatibility']=quality(entry['folder'],[target])
        manager.drafts[result['draft']]['target_agent']=target
        result['package']=True
        seen=set()
        for candidate in result['candidates']:
            if candidate['name'] in seen:candidate['conflict']='Another copy with this name is already included. Review copies separately.'
            seen.add(candidate['name'])
        return result

    def _backup_export(self, data):
        return self.backup.export([self.entry(key) for key in data.get('ids',[])],data.get('settings') is True,data.get('drafts') is True)

    def _backup_preview(self, data):
        return self.backup.preview(data,self.registered_roots())

    def _backup_map(self, data):
        return self.backup.map_destination(data,self.registered_roots())

    def _backup_restore(self, data):
        manager = self.manager
        result=self.backup.restore(data,self.registered_roots())
        if result['restartRequired']:manager.restoreRestartRequired=True
        self.catalog.refresh(generate=False);return result

    def _backup_discard(self, data):
        row=self.backup.previews.pop(data.get('id'),None)
        if row:shutil.rmtree(row['base'])
        return dict(discarded=bool(row))

    def _reconnect_roots(self, project, target):
        from .agents import PROJECT_FOLDERS
        from .projects import project_destination
        if any(Path(p['path']) == target and p['id'] != project['id']
               for p in self.projects.listing()):
            raise ValueError('This repository is already registered.')
        return {Path(project['path']) / folder / 'skills': project_destination(target, agent)
                for agent, folder in PROJECT_FOLDERS.items()}

    def _project_reconnect_preview(self, data):
        project = self.projects.get(data.get('id'))
        raw = data.get('path')
        if not isinstance(raw, str) or not raw.strip():
            raise ValueError('Enter the new repository path.')
        path = Path(raw.strip()).expanduser().resolve()
        self._reconnect_roots(project, path)
        token = uuid.uuid4().hex
        self.moves[token] = dict(kind='project', project=project, path=str(path))
        return dict(id=token, old=project['path'], new=str(path), name=project['name'])

    def _project_reconnect(self, data):
        from .projects import library_prefix
        from .desk_preferences import reconnect_records
        manager = self.manager
        row = self.moves.get(data.get('id'))
        if not row or row['kind'] != 'project':
            raise ValueError('Reconnect preview expired.')
        with manager.lock, self.projects.lock:
            project = self.projects.get(row['project']['id'])
            if project != row['project']:
                raise ValueError('Project registration changed. Review it again.')
            roots = self._reconnect_roots(project, Path(row['path']))
            if any(draft.get('target_root') in roots for draft in manager.drafts.values()):
                raise ValueError('Finish or discard this project’s previews before reconnecting.')

            # Only rekey installations directly in this project's agent roots.
            # A nested repository can be registered and maintained independently.
            # A stored path can use /var or a Windows short name. Normalize
            # both sides of a move without following a linked skill itself.
            resolved = {}
            destinations = set(roots.values())

            def remap(records):
                updated = {}
                seen = set()
                for key, value in records.items():
                    folder = Path(key)
                    parent = folder.parent
                    if parent.name == 'skills':
                        if parent not in resolved:
                            resolved[parent] = parent.resolve()
                        root = resolved[parent]
                        if root in roots or root in destinations:
                            folder = roots.get(root, root) / folder.name
                            key = str(folder)
                    if folder in seen:
                        raise ValueError('The destination already has saved skill metadata.')
                    seen.add(folder)
                    updated[key] = value
                return updated

            registry = remap(manager.registry)
            organization = dict(self.library.data, skills=remap(self.library.data['skills']))
            projects = [dict(item, path=row['path']) if item['id'] == project['id'] else item
                        for item in self.projects.items]
            prefs = StateFile(manager.state/'preferences.json', {})
            preferences = dict(prefs.value)
            if 'saved' in preferences:
                saved = preferences['saved']
                if not isinstance(saved, list) or not all(isinstance(key, str) for key in saved):
                    raise ValueError('Repair the Saved list before reconnecting.')
                for old, new in roots.items():
                    prefix = library_prefix(old)
                    saved = [library_prefix(new) + key[len(prefix):] if key.startswith(prefix)
                             else key for key in saved]
                preferences['saved'] = list(dict.fromkeys(saved))

            # Prepare all records before publishing a new registration. Restore
            # earlier writes if a later store refuses its optimistic revision.
            changes = [(manager.registry_store, registry), (self.library.store, organization),
                       (prefs, preferences), *reconnect_records(manager.state, roots),
                       (self.projects.store, projects)]
            applied = []
            try:
                for store, value in changes:
                    if store.error:
                        raise ValueError(store.error)
                    previous = store.value
                    if value != previous:
                        store.save(value)
                        applied.append((store, previous))
            except Exception:
                for store, previous in reversed(applied):
                    store.save(previous)
                raise
            manager.registry = manager.registry_store.value
            self.library.data = self.library.store.value
            self.projects.items = self.projects.store.value
            remaining = [p for p in self.catalog.roots if p not in roots]
            self.catalog.roots = list(dict.fromkeys(remaining + self.projects.roots()))
            self.moves.pop(data['id'])
        self.catalog.refresh(generate=False)
        return dict(reconnected=True)

    @staticmethod
    def _check_relocation(source, target):
        # Moving a whole Claude library would also move Claude's sync cache.
        if (in_claude_sync(target) or in_claude_sync(source)
                or any(in_claude_sync(folder) for folder in source.rglob('synced'))):
            raise ValueError('Claude synced skills are read-only. Choose a different library or destination.')

    def _relocate_preview(self, data):
        manager = self.manager
        if os.name=='nt':raise ValueError('Library relocation needs a verified Windows directory-link workflow. Keep the current location on Windows.')
        source=manager.root
        if self.projects.scope(source):raise ValueError('Project skill directories must stay inside their repository. Relocate only a personal managed library.')
        target=Path(str(data.get('path',''))).expanduser()
        if source.is_symlink() or not source.is_dir():raise ValueError('Only an ordinary managed library can be relocated.')
        self._check_relocation(source, target)
        target = target.resolve()
        if not str(data.get('path','')).strip() or target.exists() or target.is_relative_to(source.resolve()) or source.resolve().is_relative_to(target):raise ValueError('Choose a new, separate directory that does not already exist.')
        token=uuid.uuid4().hex;row=dict(id=token,kind='library',source=str(source),target=str(target),expected=tree_digest(source),parent=str(target.parent.resolve()))
        self.moves[token]=row;return dict(row,message='Copy the library, preserve the original in a recovery folder, and create a directory link at its original location so agents keep finding it.')

    def _relocate(self, data):
        manager = self.manager
        row=self.moves.get(data.get('id'))
        if not row or row['kind']!='library':raise ValueError('Relocation preview expired.')
        source,target=Path(row['source']),Path(row['target'])
        self._check_relocation(source, target)
        if source.is_symlink() or tree_digest(source)!=row['expected'] or target.exists() or str(target.parent.resolve())!=row['parent']:raise ValueError('Library or destination changed. Review relocation again.')
        operation=manager.transactions.begin('relocate-copy',target,source)
        if in_claude_sync(target) or str(target.parent.resolve()) != row['parent']:
            raise ValueError('Destination changed. Review relocation again.')
        target.parent.mkdir(parents=True,exist_ok=True);shutil.copytree(source,target)
        if tree_digest(target)!=row['expected'] or tree_digest(source)!=row['expected']:raise ValueError('Library changed during relocation. Original remains in place.')
        manager.relocations.save(dict(manager.relocations.value,**{str(source):str(target.resolve())}))
        saved=manager.state/'relocated-libraries'/uuid.uuid4().hex;saved.parent.mkdir(exist_ok=True)
        link=source.parent/('.skilldesk-link-'+uuid.uuid4().hex)
        try:
            link.symlink_to(target,target_is_directory=True)
            shutil.move(str(source),str(saved));link.rename(source)
        except BaseException:
            if saved.exists() and not source.exists():shutil.move(str(saved),str(source))
            if link.is_symlink():link.unlink()
            raise
        manager.transactions.phase(operation,'complete');self.catalog.refresh(generate=False)
        return dict(relocated=True,backup=str(saved),destination=str(target),linkedFrom=str(source))

    def _invocations(self, data):
        from .usage_history import scan
        project=self.projects.get(data['project']) if data.get('project') else None
        names={a:set() for a in ('codex','claude')}
        for entry in self.entries():
            if entry['project'] and entry['project']!=data.get('project'):continue
            for agent in names:
                if agent in entry['harnesses']:names[agent].add(entry['name'])
        return scan(list(names),days=90,project_path=project['path'] if project else None,
                    exclusions=self.history.value,invocation_names=names)

    def _history_options(self, data):
        options={}
        for key in ('projects','locations'):
            values=data.get(key,[])
            if not isinstance(values,list) or len(values)>100 or any(not isinstance(v,str) or not v.strip() or len(v)>2000 or not Path(v).expanduser().is_absolute() for v in values):raise ValueError('Enter up to 100 absolute paths per exclusion list.')
            options[key]=values
        self.history.save(options);return options

    def _recommendation_runs(self, data):
        return dict(runs=[{k:r[k] for k in ('id','target','checkedAt','sampled','summary')} for r in self.recommendations.runs])

    def _recommendation_compare(self, data):
        return self.recommendations.compare_runs(data.get('left'),data.get('right'))

    def _sample_save(self, data):
        manager = self.manager
        sample=self.recommendations.prepare(data,[])
        token=uuid.uuid4().hex;base=manager.state/'reviewed-samples';base.mkdir(exist_ok=True)
        if len(list(base.glob('*.json')))>=20:raise ValueError('Delete a saved sample before adding another.')
        atomic_json(base/(token+'.json'),dict(sample,savedAt=time.time()))
        return dict(saved=token)

    def _samples(self, data):
        manager = self.manager
        rows=[]
        for file in (manager.state/'reviewed-samples').glob('*.json'):
            try:
                value=json.loads(file.read_text(encoding='utf-8'));rows.append(dict(id=file.stem,target=value['target'],savedAt=value['savedAt'],count=len(value['excerpts'])))
            except (ValueError,OSError,KeyError):continue
        return dict(samples=rows)

    def _sample(self, data):
        manager = self.manager
        op = data.get('op')
        token=data.get('id')
        if not isinstance(token,str) or len(token)!=32 or any(c not in '0123456789abcdef' for c in token):raise ValueError('Invalid sample.')
        path=manager.state/'reviewed-samples'/(token+'.json')
        if op=='sample-delete':path.unlink();return dict(deleted=True)
        value=json.loads(path.read_text(encoding='utf-8'));sample=dict(value,checkedAt=value['savedAt'],sampled=len(value['excerpts']),found=len(value['excerpts']),notes=['Explicitly saved sample; refresh live history for current coverage.'],coverage={},sources=[value['target']],partial=True,limits={},breakdown=[])
        preview=uuid.uuid4().hex;self.recommendations.previews[preview]=dict(sample=sample,expires=time.time()+900)
        return dict(sample,preview=preview)
