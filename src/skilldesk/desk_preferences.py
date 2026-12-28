"""Machine-local display choices, kept out of skill folders and portable exports."""
import hashlib
import json

from .durable_state import StateFile


def preference(state, request):
    """Paths are fixed-size hashes, never names or paths supplied by the UI."""
    operation = request.get('op')
    directory = state / 'desk-preferences'
    if directory.is_symlink():
        raise ValueError('Cannot use a linked preferences folder.')

    def record(key):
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

    if operation == 'read':
        keys = request.get('keys')
        if not isinstance(keys, list) or not 1 <= len(keys) <= 32:
            raise ValueError('Choose 1 to 32 preferences.')
        return [record(key).value for key in keys]
    if operation not in ('set', 'remove'):
        raise ValueError('Unknown preference operation.')
    file = record(request.get('key'))
    current = file.value.get('revision', 0)
    if current != request.get('revision'):
        raise ValueError('These preferences have changed. Reload before saving.')
    value = request['value'] if operation == 'set' else None
    if len(json.dumps(value, ensure_ascii=False, allow_nan=False).encode('utf-8')) > 2_000_000:
        raise ValueError('This preference is too large to save.')
    # Keep a revision even after removal so a stale window cannot silently undo it.
    file.save(dict(value=value, revision=current + 1))
    return dict(revision=current + 1)
