"""Materialize local skills as independent, private files before service startup."""
from dataclasses import dataclass
from itertools import islice
import os
from pathlib import Path
import stat
from .agents import in_claude_sync


# Do not import service modules here. Some initialize paths from the environment.
@dataclass
class CopyBudget:
    """One budget for all agent libraries in this preview profile."""
    profile: Path
    max_skills: int = 500
    max_files: int = 10_000
    max_bytes: int = 100_000_000
    max_file_bytes: int = 10_000_000
    max_skill_bytes: int = 30_000_000
    max_entries: int = 50_000
    skills: int = 0
    files: int = 0
    bytes: int = 0
    entries: int = 0
    read_failed: bool = False


_EXCLUDED = {
    '.git', '.hg', '.svn', '.cache', '.venv', 'venv', '.tox', '__pycache__',
    '.mypy_cache', '.pytest_cache', '.ruff_cache', 'node_modules', '.npm',
    '.pnpm-store', '.yarn', '.next', 'vendor', 'target', 'build', 'dist',
    '.ds_store', 'thumbs.db', '.env', '.envrc', '.ssh', '.aws', '.gnupg',
    '.netrc', '.npmrc', '.pypirc', '.credentials', 'credentials.json',
    'auth.json', '.secrets', 'secrets.json', 'id_rsa', 'id_ed25519',
}
_ERRORS = (OSError, ValueError, RuntimeError)


def _excluded(name):
    key = name.casefold()
    return (key in _EXCLUDED or key.startswith('.env.')
            or key.endswith(('.pem', '.key', '.pfx', '.p12', '.pyc', '.pyo')))


def _ordinary(path):
    info = path.lstat()
    if (stat.S_ISLNK(info.st_mode)
            or getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
        raise ValueError('Linked item in a preview tree.')
    return info


def _new_library(profile, destination):
    # Check each component before descending. Never merge into a prior preview.
    parts = destination.absolute().relative_to(profile.absolute()).parts
    if not parts or '..' in parts:
        raise ValueError('Choose a new library inside the preview profile.')
    profile.mkdir(mode=0o700, parents=True, exist_ok=True)
    _ordinary(profile)
    parent = profile.resolve(strict=True)
    for part in parts[:-1]:
        parent /= part
        parent.mkdir(mode=0o700, exist_ok=True)
        _ordinary(parent)
    target = parent / parts[-1]
    target.mkdir(mode=0o700)
    return target


def _names(folder, budget, limit, *, skip_entrypoint=False):
    # Limit enumeration too, including directories with no regular files.
    if not stat.S_ISDIR(_ordinary(folder).st_mode) or folder.resolve(strict=True) != folder:
        raise ValueError('Preview source folder changed.')
    count = max(0, min(limit, budget.max_entries - budget.entries))
    with os.scandir(folder) as listing:
        supporting = (entry.name for entry in listing
                      if not skip_entrypoint or entry.name.casefold() != 'skill.md')
        names = list(islice(supporting, count + 1))
    budget.entries += min(len(names), count)
    return sorted(names[:count]), len(names) > count


def _copy_file(path, target, budget, remaining):
    original = _ordinary(path)
    size = original.st_size
    if (not stat.S_ISREG(original.st_mode) or original.st_nlink != 1
            or budget.files >= budget.max_files or size < 0
            or size > min(remaining, budget.max_file_bytes, budget.max_bytes - budget.bytes)
            or path.resolve(strict=True) != path):
        raise ValueError('Unsupported or oversized preview file.')
    # Never wait on a substituted FIFO. Verify the opened file before reading
    # and limit the read even if a file grows while it is being copied.
    flags = os.O_RDONLY | getattr(os, 'O_BINARY', 0) | getattr(os, 'O_NOFOLLOW', 0)
    flags |= getattr(os, 'O_NONBLOCK', 0)
    with os.fdopen(os.open(path, flags), 'rb') as stream:
        if not os.path.samestat(original, os.fstat(stream.fileno())):
            raise ValueError('Preview file was replaced.')
        data = stream.read(size + 1)
        current = _ordinary(path)
        if (len(data) != size or not os.path.samestat(original, current) or current.st_nlink != 1
                or original.st_mtime_ns != current.st_mtime_ns or current.st_size != size):
            raise ValueError('Preview file changed while reading.')
    if target.parent.resolve(strict=True) != target.parent:
        raise ValueError('Preview destination changed.')
    mode = 0o600 | (original.st_mode & stat.S_IXUSR)
    fd = os.open(target, os.O_CREAT | os.O_EXCL | os.O_WRONLY | getattr(os, 'O_BINARY', 0), mode)
    try:
        with os.fdopen(fd, 'wb') as stream:
            stream.write(data)
    except OSError:
        target.unlink(missing_ok=True)
        raise
    budget.files += 1
    budget.bytes += size


def _copy_skill(folder, target, budget):
    first_file, first_byte = budget.files, budget.bytes
    target.mkdir(mode=0o700)
    try:
        _copy_file(folder/'SKILL.md', target/'SKILL.md', budget, budget.max_skill_bytes)
    except _ERRORS:
        target.rmdir()
        raise
    budget.skills += 1
    omitted = 0
    # The entrypoint always gets priority over optional supporting files.
    first_entry = budget.entries
    pending = [(folder, target, 0)]
    while pending:
        source, destination, depth = pending.pop()
        try:
            remaining = 4_000 - (budget.entries - first_entry)
            names, truncated = _names(source, budget, remaining, skip_entrypoint=depth == 0)
        except _ERRORS as error:
            if isinstance(error, OSError):
                budget.read_failed = True
            omitted += 1
            continue
        omitted += int(truncated)
        for name in names:
            path = source/name
            try:
                if _excluded(name):
                    omitted += 1
                elif stat.S_ISDIR(_ordinary(path).st_mode):
                    if depth >= 16:
                        omitted += 1
                        continue
                    (destination/name).mkdir(mode=0o700)
                    pending.append((path, destination/name, depth + 1))
                elif budget.files - first_file >= 1_000:
                    omitted += 1
                else:
                    remaining = budget.max_skill_bytes - (budget.bytes - first_byte)
                    _copy_file(path, destination/name, budget, remaining)
            except _ERRORS as error:
                if isinstance(error, OSError):
                    budget.read_failed = True
                omitted += 1
    return omitted


def copy_library(source: Path, destination: Path, budget: CopyBudget, *, synced=False) -> dict:
    """Copy immediate skill folders, counting omitted subtrees as single items."""
    counts = dict(copied=0, skipped=0, omitted=0, unavailable=0)
    profile = budget.profile.resolve()
    try:
        root = source.resolve()
        if synced and root != source:
            raise ValueError('Claude sync directory changed during refresh.')
    except _ERRORS:
        root = None
    if root and (profile.is_relative_to(root) or root.is_relative_to(profile)):
        raise ValueError('Keep the preview profile separate from the source library.')
    target = _new_library(budget.profile, destination)
    if root is None:
        counts['unavailable'] = 1
        return counts
    try:
        names, truncated = _names(root, budget, budget.max_entries)
    except FileNotFoundError:
        if synced:
            counts['unavailable'] = 1
        return counts
    except _ERRORS:
        counts['unavailable'] = 1
        return counts
    counts['skipped'] += int(truncated)
    for name in names:
        if name.startswith('.') or name.casefold() in {'node_modules', '__pycache__', 'venv'}:
            continue
        try:
            # Resolve the top-level alias once. Nothing below it may be linked.
            if synced:
                _ordinary(root/name)
            folder = (root/name).resolve(strict=True)
            if synced and folder != root/name:
                raise ValueError('Claude sync directory changed during refresh.')
            if not synced and (in_claude_sync(folder)
                               or (folder != root/name and in_claude_sync(root/name))):
                # Never materialize a writable alias to a Claude-managed copy.
                continue
            if not folder.is_dir():
                continue
            if folder.is_relative_to(profile) or profile.is_relative_to(folder) or root.is_relative_to(folder):
                counts['skipped'] += 1
                continue
            try:
                (folder/'SKILL.md').lstat()
            except FileNotFoundError:
                continue
            if budget.skills >= budget.max_skills or budget.files >= budget.max_files:
                counts['skipped'] += 1
                continue
            counts['omitted'] += _copy_skill(folder, target/name, budget)
            counts['copied'] += 1
        except _ERRORS as error:
            if isinstance(error, OSError):
                budget.read_failed = True
            counts['skipped'] += 1
    return counts
