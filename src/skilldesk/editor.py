"""Private working text and reviewed, whole-folder skill edits."""
import json
from pathlib import Path
import re
import shutil
import tempfile
import time

import yaml

from .agents import LABELS, in_claude_sync, native_agent, personal_root
from .advanced_drafts import file_diff
from .durable_state import StateFile
from .experience import tree_digest
from .management import metadata, validate_folder


def _parts(text):
    """Retain the delimiters, BOM and exact line endings from the original file."""
    meta = metadata(text)
    match = re.match(r'^\ufeff?---[ \t]*\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|$)', text, re.S)
    return meta, match, text[match.end():]


def _quoted(value):
    # JSON strings are YAML double-quoted scalars. Escape YAML-specific line breaks.
    return (json.dumps(value, ensure_ascii=False).replace('\x85', r'\x85')
            .replace('\u2028', r'\u2028').replace('\u2029', r'\u2029'))


def _document(original, fields):
    """Edit exactly the selected scalar spans. Never reserialize unrelated YAML."""
    body = fields['body'].replace('\r\n', '\n')
    values = {key: fields[key] for key in ('name', 'description')}
    if not original:
        header = '---\n' + ''.join(f'{k}: {_quoted(v)}\n' for k, v in values.items()) + '---\n'
        expected = values
    else:
        old, match, previous = _parts(original)
        expected = dict(old, **values)
        header = original[:match.end()]
        newline = '\r\n' if header.split('\n', 1)[0].endswith('\r') else '\n'
        body = previous if previous.replace('\r\n', '\n') == body else body.replace('\n', newline)
        edits = []
        nodes = yaml.compose(match[1], Loader=yaml.SafeLoader).value
        for key, value in values.items():
            if old[key] == value:
                continue
            pairs = [(k, v) for k, v in nodes if k.value == key]
            if len(pairs) != 1 or pairs[0][1].start_mark.index < pairs[0][0].end_mark.index:
                raise ValueError(f'Edit the shared or ambiguous YAML field {key} in the original file.')
            node = pairs[0][1]
            start = match.start(1) + node.start_mark.index
            end = match.start(1) + node.end_mark.index
            # A block scalar can own the newline before the next field.
            end = len(header[:end].rstrip('\r\n'))
            edits.append((start, end, _quoted(value)))
        for start, end, replacement in sorted(edits, reverse=True):
            header = header[:start] + replacement + header[end:]
    text = header + body
    if len(text.encode('utf-8')) > 200_000:
        raise ValueError('Keep SKILL.md, including its metadata, within 200 KB.')
    if metadata(text) != expected:
        raise ValueError('These fields share YAML values. Edit the original file to preserve its metadata.')
    return text


def _key(data):
    mode = data.get('mode')
    key = data.get('id', '')
    if (mode not in ('new', 'copy', 'edit') or not isinstance(key, str)
            or len(key) > 512 or bool(key) != (mode != 'new')):
        raise ValueError('Choose a skill to edit, duplicate or create.')
    return mode + ':' + key


def _fields(data):
    _key(data)
    fields = dict(mode=data['mode'], id=data.get('id', ''), expected=data.get('expected', ''),
                  target=data.get('target'), cover=data.get('cover'))
    if fields['target'] not in ('shared', *LABELS):
        raise ValueError('Choose a destination agent.')
    if fields['cover'] is not None and (type(fields['cover']) is not int or not 0 <= fields['cover'] <= 8):
        raise ValueError('Choose one of the available covers.')
    if not isinstance(fields['expected'], str) or not re.fullmatch(
            '' if fields['mode'] == 'new' else '[a-f0-9]{64}', fields['expected']):
        raise ValueError('Reopen the skill to check its current version.')
    # Working text may be unfinished. Full metadata validation happens at preview.
    for key, maximum in [('name', 256), ('description', 4096), ('body', 200_000)]:
        value = data.get(key)
        if not isinstance(value, str) or len(value) > maximum or '\0' in value:
            raise ValueError(f'Use text up to {maximum:,} characters for {key}.')
        fields[key] = value
    return fields


class Editor:
    def __init__(self, workbench):
        self.workbench = workbench
        self.manager = workbench.manager
        self.store = StateFile(self.manager.state / 'editor-drafts.json', {})
        try:
            for key, row in self.store.value.items():
                if (not isinstance(row, dict) or _key(row) != key or
                        type(row.get('savedAt')) not in (float, int)):
                    raise ValueError('Invalid draft record.')
                _fields(row)
        except ValueError:
            self.store.error = 'Saved editor drafts are malformed. The original file is preserved.'
            self.store.value = {}

    def drafts(self, data):
        if self.store.error:
            raise ValueError(self.store.error)
        return dict(drafts=sorted(self.store.value.values(), key=lambda row: row['savedAt'], reverse=True))

    def save(self, data):
        key = _key(data)
        fields = _fields(data)
        if len(self.store.value) >= 50 and key not in self.store.value:
            raise ValueError('Finish or discard one of your 50 working drafts first.')
        fields['savedAt'] = time.time()
        self.store.save({**self.store.value, key: fields})
        return dict(saved=True, savedAt=fields['savedAt'])

    def delete(self, data):
        key = _key(data)
        self.store.save({k: v for k, v in self.store.value.items() if k != key})
        return dict(deleted=True)

    def _source(self, data):
        entry = self.workbench.entry(data['id'])
        folder = Path(entry['folder'])
        readonly = entry.get('readOnly') or in_claude_sync(folder)
        if readonly and data['mode'] == 'edit':
            raise ValueError('Claude synced skills are read-only. Edit a copy instead.')
        if Path(entry['library']) not in self.workbench.registered_roots():
            raise ValueError('Reconnect the library and reopen the skill.')
        if data['mode'] == 'edit' and (folder.parent != Path(entry['library'])
                                       or folder.name != entry['name']):
            raise ValueError('To change the installed name, edit a copy.')
        instructions = folder / 'SKILL.md'
        if folder.is_symlink() or folder.is_junction() or instructions.lstat().st_size > 200_000:
            raise ValueError('Choose an unlinked skill with a SKILL.md file up to 200 KB.')
        if any(item.is_junction() or item.name == '.git' for item in folder.rglob('*')):
            raise ValueError('Edit this skill in its original repository or linked folder.')
        expected = tree_digest(folder)
        validate_folder(folder)
        raw = instructions.read_bytes().decode('utf-8')
        meta, _, body = _parts(raw)
        if tree_digest(folder) != expected or meta['name'] != entry['name']:
            raise ValueError('The source changed. Refresh the library and reopen this skill.')
        target = 'claude' if readonly else native_agent(folder.parent)
        fields = dict(id=entry['id'], mode=data['mode'], expected=expected, target=target,
                      name=meta['name'], description=meta['description'], body=body.replace('\r\n', '\n'))
        return fields, entry, folder, raw

    def open(self, data):
        key = _key(data)
        if data['mode'] == 'new':
            fields = dict(id='', mode='new', expected='', target='shared', name='', description='', body='')
        else:
            fields, _, _, _ = self._source(data)
            if data['mode'] == 'copy':
                fields['name'] = fields['name'][:58].rstrip('-') + '-copy'
        return dict(fields, saved=self.store.value.get(key))

    def preview(self, data):
        fields = _fields(data)
        mode, target = fields['mode'], fields['target']
        manager = self.manager
        original = ''
        folder = None
        if mode != 'new':
            source, entry, folder, original = self._source(fields)
            if source['expected'] != fields['expected']:
                raise ValueError('The source changed since editing began. Reopen it to compare your draft.')
            if mode == 'edit' and (source['name'] != fields['name'] or target != source['target']):
                raise ValueError('Keep the installed name and agent when editing. Edit a copy to change them.')
            if mode == 'copy' and source['name'] == fields['name']:
                raise ValueError('Choose a different name for the new copy.')
        proposed = _document(original, fields)
        if mode == 'edit':
            if original == proposed:
                raise ValueError('There are no changes to review.')
            root = folder.parent
            origin = manager.registry.get(str(folder), {})
            kind, label = 'Local edit', origin.get('source', str(folder))
        else:
            root = manager.root if target == 'shared' else personal_root(target)
            kind = 'User Created' if mode == 'new' else 'Harness Copy'
            label = 'Written in Skill-Desk' if mode == 'new' else 'Duplicated from ' + source['name']
        if not manager.root_link_allowed(root):
            raise ValueError('Choose a writable, registered library.')
        roots = [root]
        if mode != 'edit' and target in ('shared', 'codex'):
            roots = list(dict.fromkeys([root, manager.root, personal_root('codex')]))
        # Keep all supporting files and permissions. Copy links as links so a
        # concurrent substitution cannot redirect a write before verification.
        with tempfile.TemporaryDirectory(prefix='skilldesk-editor-') as work:
            stage = Path(work) / 'skill'
            if folder is None:
                stage.mkdir()
            else:
                shutil.copytree(folder, stage, symlinks=True, ignore=shutil.ignore_patterns('.git'))
                if tree_digest(stage) != fields['expected']:
                    raise ValueError('The source could not be copied exactly. Check the original files.')
            (stage / 'SKILL.md').write_bytes(proposed.encode('utf-8'))
            preview = manager.stage([stage], kind, label, root, roots)
        try:
            draft = manager.drafts[preview['draft']]
            draft['target_agent'] = native_agent(root) if target == 'shared' else target
            candidate = preview['candidates'][0]
            if mode == 'edit':
                draft['editTarget'] = [source['name'], fields['expected']]
                draft['kind'] = origin.get('kind', kind)
                if entry.get('project'):
                    draft['project_path'] = self.workbench.projects.get(entry['project'])['path']
                review = manager.comparison(dict(draft=preview['draft'], candidate='0'))
                if review['added'] or review['removed'] or review['changed'] != ['SKILL.md']:
                    raise ValueError('Supporting files changed. Refresh the library and try again.')
                preview['review'] = review
            else:
                if candidate['conflict']:
                    raise ValueError(candidate['conflict'])
                review = file_diff(original.encode('utf-8'), candidate['content'].encode('utf-8'), 'SKILL.md')
            return dict(preview, target=target, diff=review['diff'], truncated=review['truncated'])
        except Exception:
            manager.discard(preview)
            raise
