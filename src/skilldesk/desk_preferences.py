"""Machine-local display choices, kept out of skill folders and portable exports."""
import hashlib
import json

from .durable_state import StateFile


def _record(state, key):
    directory = state / 'desk-preferences'
    if directory.is_symlink():
        raise ValueError('Cannot use a linked preferences folder.')
    if not isinstance(key, str) or not 1 <= len(key) <= 1024:
        raise ValueError('Invalid preference name.')
    name = hashlib.sha256(key.encode('utf-8')).hexdigest()
    path = directory / (name + '.json')
    if path.is_symlink():
        raise ValueError('Cannot use a linked preference.')
    file = StateFile(path, {})
    if file.error:
        raise ValueError(file.error)
    return file


def reconnect_records(state, roots):
    """Plan per-copy preference moves alongside the project metadata transaction."""
    from .projects import library_prefix

    def edit(store, value):
        return store, dict(value=value, revision=store.value.get('revision', 0) + 1)

    templates = _record(state, 'quick.templates')
    updated = dict(templates.value.get('value') or {})
    for old, new in roots.items():
        if old == new or not new.is_dir():
            continue
        for folder in new.iterdir():
            if not (folder/'SKILL.md').is_file():
                continue
            before = library_prefix(old) + folder.name
            after = library_prefix(new) + folder.name
            if before in updated:
                if after in updated:
                    raise ValueError('The destination already has a prompt template.')
                updated[after] = updated.pop(before)
            source = _record(state, 'insights.examples.'+before)
            if source.value.get('value') is not None:
                dest = _record(state, 'insights.examples.'+after)
                if dest.value.get('value') is not None:
                    raise ValueError('The destination already has description examples.')
                yield edit(dest, source.value['value'])
                yield edit(source, None)
    if updated != (templates.value.get('value') or {}):
        yield edit(templates, updated)


def preference(state, request):
    """Paths are fixed-size hashes, never names or paths supplied by the UI."""
    operation = request.get('op')
    if operation == 'read':
        keys = request.get('keys')
        if not isinstance(keys, list) or not 1 <= len(keys) <= 32:
            raise ValueError('Choose 1 to 32 preferences.')
        return [_record(state, key).value for key in keys]
    if operation not in ('set', 'remove'):
        raise ValueError('Unknown preference operation.')
    file = _record(state, request.get('key'))
    current = file.value.get('revision', 0)
    if current != request.get('revision'):
        raise ValueError('These preferences have changed. Reload before saving.')
    value = request['value'] if operation == 'set' else None
    if len(json.dumps(value, ensure_ascii=False, allow_nan=False).encode('utf-8')) > 2_000_000:
        raise ValueError('This preference is too large to save.')
    # Keep a revision even after removal so a stale window cannot silently undo it.
    file.save(dict(value=value, revision=current + 1))
    return dict(revision=current + 1)
