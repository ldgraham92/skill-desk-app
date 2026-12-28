"""Supported local agents and their native skill destinations."""
import os
from pathlib import Path
import stat

LABELS = {'codex':'Codex', 'claude':'Claude Code', 'opencode':'OpenCode', 'cursor':'Cursor'}
PROJECT_FOLDERS = {'codex':'.agents', 'claude':'.claude', 'opencode':'.opencode', 'cursor':'.cursor'}
HISTORY_AGENTS = {'codex', 'claude'}


def personal_root(agent, home=None):
    home = home if home is not None else Path.home()
    if agent == 'codex': root = Path(os.environ.get('CODEX_HOME') or home/'.codex')
    elif agent == 'claude': root = Path(os.environ.get('CLAUDE_CONFIG_DIR') or home/'.claude')
    elif agent == 'opencode': root = Path(os.environ.get('XDG_CONFIG_HOME') or home/'.config')/'opencode'
    elif agent == 'cursor': root = home/'.cursor'
    else: raise ValueError('Choose a supported agent.')
    return (root.expanduser()/'skills').resolve()


def native_agent(root):
    root = Path(root).resolve()
    for agent, variable in [('codex','CODEX_HOME'),('claude','CLAUDE_CONFIG_DIR')]:
        if os.environ.get(variable) and root == (Path(os.environ[variable]).expanduser()/'skills').resolve(): return agent
    if root.parent.name == 'opencode': return 'opencode'
    if root.parent.name == '.codex': return 'codex'
    for agent, folder in PROJECT_FOLDERS.items():
        if root.parent.name == folder: return agent
    return 'codex'


def compatible_agents(root):
    agent = native_agent(root)
    # These agents document compatibility with the other skill directories.
    if agent == 'codex': return ['codex','cursor','opencode'] if Path(root).parent.name == '.agents' else ['codex','cursor']
    if agent == 'claude': return ['claude','cursor','opencode']
    return [agent]


def _ordinary_children(folder, *, strict=False):
    """Claude's sync layout has exactly two directory levels. Never follow aliases."""
    try:
        names = sorted(folder.iterdir())
    except OSError:
        if strict:
            raise
        return
    for child in names:
        if child.name.startswith('.'):
            continue
        try:
            if _plain_directory(child):
                yield child
        except OSError:
            if strict:
                raise


def _plain_directory(path):
    info = path.lstat()
    return stat.S_ISDIR(info.st_mode) and not (
        getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)


def claude_library(root):
    if root.name.casefold() == 'skills' and (
            root.parent.name.casefold() == '.claude' or native_agent(root) == 'claude'):
        return True
    # The configured personal library may itself be a link to a directory
    # whose resolved path no longer ends in .claude/skills.
    try:
        return root == personal_root('claude')
    except (OSError, RuntimeError, ValueError):
        return False


def claude_sync_groups(root, *, strict=False):
    """During refresh distinguish a removed sync folder from a failed scan."""
    if not claude_library(root):
        return
    try:
        ordinary = _plain_directory(root/'synced')
    except FileNotFoundError:
        return
    except OSError:
        if strict:
            raise
        return
    if ordinary:
        yield from _ordinary_children(root/'synced', strict=strict)


def claude_synced_folders(root):
    for group in claude_sync_groups(root):
        for folder in _ordinary_children(group):
            try:
                info = (folder/'SKILL.md').lstat()
                if (stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and
                        not getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
                    yield folder
            except OSError:
                continue


def in_claude_sync(path):
    """Also protect a writable library alias that points at Claude's managed tree."""
    def contains(candidate):
        return any(base.name.casefold() == 'synced' and claude_library(base.parent)
                   for base in (candidate, *candidate.parents))
    path = Path(path)
    return contains(path) or contains(path.resolve())


def starter(agent, name, task):
    invocation = ('/' if agent in {'claude','cursor'} else '$') + name
    if agent == 'opencode': invocation = 'Use the '+name+' skill.'
    return invocation+' '+task.strip()
