"""Seed the personal preview once. No production state files become live state."""
import hashlib
import json
import os
from pathlib import Path
import secrets
import shutil
import tempfile

from .agents import PROJECT_FOLDERS, personal_root, claude_sync_groups
from .experience import VERSION
from .platform_support import data_dir
from .preview_copy import CopyBudget, copy_library
from .preview_profile import activate, verify_tree
from .projects import project_destination

PROFILE = '.skill-desk-personal-preview'
FIELDS = ('copied', 'skipped', 'omitted', 'projects', 'unavailable')


def _read(path):
    if not path.is_file() or path.is_symlink():
        raise ValueError('Expected an ordinary preview record.')
    with path.open('rb') as stream:
        raw = stream.read(2_000_001)
    if len(raw) > 2_000_000:
        raise ValueError('Preview record exceeds the size limit.')
    return json.loads(raw.decode('utf-8-sig'))


def _write(path, data):
    with path.open('x', encoding='utf-8') as stream:
        json.dump(data, stream)


def _project_list(counts):
    path = data_dir()/'projects.json'
    try:
        if not path.exists():
            return []
        rows = _read(path)
        if not isinstance(rows, list):
            raise ValueError('Invalid registration list.')
        counts['unavailable'] += max(0, len(rows) - 50)
        return rows[:50]
    except (OSError, ValueError, RecursionError):
        counts['unavailable'] += 1
        return []


def _seed(stage, profile):
    counts = dict.fromkeys(FIELDS, 0)
    budget = CopyBudget(profile=stage)
    state = stage/'state'
    state.mkdir(mode=0o700)
    sources = set()

    def copy(source, relative):
        # Several agents may refer to one physical library. Mirror it only once.
        source = source.expanduser().resolve()
        if source in sources:
            return
        if source.is_relative_to(profile) or profile.is_relative_to(source):
            raise ValueError('The preview must be separate from the source libraries.')
        result = copy_library(source, stage/relative, budget)
        sources.add(source)
        for key, value in result.items():
            counts[key] += value

    override = os.environ.get('SKILL_DESK_ROOT')
    copy(Path(override) if override else Path.home()/'.agents/skills', '.agents/skills')
    if not override:
        for agent, relative in [('codex', '.codex'), ('claude', '.claude'),
                                ('opencode', '.config/opencode'), ('cursor', '.cursor')]:
            try:
                root = personal_root(agent)
            except (OSError, RuntimeError, ValueError):
                counts['unavailable'] += 1
                continue
            copy(root, relative+'/skills')

    projects = []
    for row in _project_list(counts):
        try:
            path, name = row['path'], row['name']
            if not isinstance(path, str) or not isinstance(name, str) or not Path(path).is_absolute():
                raise ValueError('Expected an absolute repository path and display name.')
            root = Path(path).resolve(strict=True)
            if not root.is_dir() or not (root/'.git').exists() or root.is_relative_to(profile):
                raise ValueError('Project unavailable.')
        except (KeyError, OSError, RuntimeError, TypeError, ValueError):
            counts['unavailable'] += 1
            continue
        # Rebuild a minimal, disconnected project. Never copy a repository,
        # project notes, absolute source paths, agent configuration or app state.
        key = secrets.token_hex(12)
        relative = Path('projects')/key
        (stage/relative/'.git').mkdir(mode=0o700, parents=True)
        for agent, folder in PROJECT_FOLDERS.items():
            try:
                source = project_destination(root, agent)
            except (OSError, RuntimeError, ValueError):
                counts['unavailable'] += 1
                continue
            copy(source, relative/folder/'skills')
        projects.append(dict(id=key, name=name[:80], path=str(profile/relative)))
    counts['projects'] = len(projects)
    _write(state/'projects.json', projects)
    _write(state/'preferences.json', dict(walkthrough=1, whatsNew=VERSION))
    _write(stage/'snapshot.json', counts)


def _refresh_synced(home):
    """Rebuild only the read-only Claude cache. Never replace a user library."""
    counts = dict(synced=0, syncSkipped=0)
    if os.environ.get('SKILL_DESK_ROOT'):
        return counts
    destination = home/'.claude/skills/synced'
    marker = '.skill-desk-synced-cache'
    retained = False
    try:
        retained = (destination/marker).is_file()
        if destination.exists() and not retained:
            counts['syncSkipped'] = 1
            return counts
        root = personal_root('claude')
        if root.is_relative_to(home) or home.is_relative_to(root):
            raise ValueError('The synced library must be separate from its preview.')
        groups = list(claude_sync_groups(root, strict=True))
        if not groups and not destination.exists():
            return counts
        with tempfile.TemporaryDirectory(prefix='.sync-', dir=home) as temp:
            stage = Path(temp)/'synced'
            stage.mkdir(mode=0o700)
            (stage/marker).touch(mode=0o600)
            budget = CopyBudget(profile=stage)
            for group in groups[:500]:
                # Avoid exposing the account ID in preview paths.
                key = hashlib.sha256(os.fsencode(group)).hexdigest()[:16]
                result = copy_library(group, stage/key, budget, synced=True)
                counts['synced'] += result['copied']
                counts['syncSkipped'] += result['skipped'] + result['unavailable'] + result['omitted']
                if retained and (result['unavailable'] or budget.read_failed):
                    raise OSError('Could not finish reading the Claude sync folder.')
            counts['syncSkipped'] += max(0, len(groups)-500)
            destination.parent.mkdir(parents=True, exist_ok=True)
            previous = Path(temp)/'previous'
            if destination.exists():
                if not (destination/marker).is_file():
                    raise ValueError('Unrecognized sync folder.')
                destination.rename(previous)
            try:
                stage.rename(destination)
            except OSError:
                if previous.exists() and not destination.exists():
                    previous.rename(destination)
                raise
    except (OSError, RuntimeError, ValueError):
        counts.update(synced=0, syncSkipped=max(1, counts['syncSkipped']))
        if retained and (destination/marker).is_file():
            counts['syncStale'] = True
            counts['synced'] = sum(1 for path in destination.glob('*/*/SKILL.md') if path.is_file())
    return counts


def configure():
    # Build in a fresh private sibling. A failure never publishes a partial
    # snapshot, and relaunching never refreshes over a user's trial edits.
    base = Path.home().resolve(strict=True)
    home = base/PROFILE
    if not os.path.lexists(home):
        stage = Path(tempfile.mkdtemp(prefix='.skill-desk-copy-', dir=base))
        try:
            _seed(stage, home)
            if os.path.lexists(home):
                raise ValueError('A preview already exists.')
            stage.rename(home)
        finally:
            if stage.exists():
                shutil.rmtree(stage)

    verify_tree(home)
    counts = _read(home/'snapshot.json')
    if not isinstance(counts, dict) or any(type(counts.get(k)) is not int or counts[k] < 0 for k in FIELDS):
        raise ValueError('Invalid preview snapshot.')
    # A modified registration may never point a watcher or installer outside
    # this profile, even across service restarts.
    records = _read(home/'state/projects.json')
    if not isinstance(records, list):
        raise ValueError('Invalid preview projects.')
    for item in records:
        key = item['id']
        if (not isinstance(key, str) or len(key) != 24 or any(c not in '0123456789abcdef' for c in key)
                or item['path'] != str(home/'projects'/key)):
            raise ValueError('A project points outside the personal preview.')
    activate(home, {**{key: counts[key] for key in FIELDS}, **_refresh_synced(home)})
