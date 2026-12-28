"""Read one text file from an installed skill without staging or changing it."""
import os
from pathlib import Path
import stat

from .management import skill_document
from .skill_packages import portable_path

MAX_FILES = 1_000
MAX_ENTRIES = 2_000  # Includes skipped files and empty directories.
MAX_TEXT_BYTES = 200_000
PRIVATE_NAMES = {'.git', '.env', '.ssh', '.aws', '.credentials', 'credentials.json', 'auth.json'}


def _linked(info):
    return stat.S_ISLNK(info.st_mode) or bool(
        getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    )


def _list(root):
    """Collect a bounded allowlist. Reserve the first slot for the instructions."""
    instructions = (root / 'SKILL.md').lstat()
    if _linked(instructions) or not stat.S_ISREG(instructions.st_mode):
        raise OSError('Missing or linked instructions.')
    files = {'SKILL.md': instructions}
    folders = [root]
    scanned = 0
    omitted = False
    while folders:
        folder = folders.pop()
        try:
            if folder.resolve(strict=True) != folder:
                omitted = True
                continue
            with os.scandir(folder) as items:
                for item in items:
                    scanned += 1
                    if scanned > MAX_ENTRIES:
                        return files, True
                    path = Path(item.path)
                    name = path.relative_to(root).as_posix()
                    if name == 'SKILL.md':
                        continue
                    lower = item.name.lower()
                    if lower in PRIVATE_NAMES or lower.startswith('.env.'):
                        omitted = True
                        continue
                    try:
                        name.encode('utf-8')
                        portable_path(name)
                        # DirEntry.stat can omit file identities on Windows.
                        info = path.lstat()
                    except (OSError, ValueError):
                        omitted = True
                        continue
                    if _linked(info):
                        omitted = True
                    elif stat.S_ISDIR(info.st_mode):
                        folders.append(path)
                    elif stat.S_ISREG(info.st_mode):
                        if len(files) == MAX_FILES:
                            return files, True
                        files[name] = info
                    else:
                        omitted = True
        except (OSError, RuntimeError):
            omitted = True
    return files, omitted


def _read(root, name, expected):
    # Recheck containment and identity after enumeration. A replacement must
    # never supply bytes, even if a link or file changes while opening it.
    target = skill_document(root, name)
    if target != root / name or not os.path.samestat(target.lstat(), expected):
        raise OSError('The file changed.')
    flags = (os.O_RDONLY | getattr(os, 'O_BINARY', 0) | getattr(os, 'O_NOFOLLOW', 0)
             | getattr(os, 'O_NONBLOCK', 0))
    with os.fdopen(os.open(target, flags), 'rb') as stream:
        if not os.path.samestat(os.fstat(stream.fileno()), expected):
            raise OSError('The file changed.')
        return stream.read(MAX_TEXT_BYTES + 1)


def preview(entry, path=None):
    """The caller resolves entry from Workbench.entry, never from request paths."""
    name = 'SKILL.md' if path is None else path
    if not isinstance(name, str):
        raise ValueError('Choose a file in this skill.')
    try:
        portable_path(name)
    except ValueError as error:
        raise ValueError('Choose a file in this skill.') from error
    result = dict(path=name, files=[], text='', message='', partial=False)
    try:
        root = Path(entry['folder']).resolve(strict=True)
        files, omitted = _list(root)
    except (OSError, RuntimeError):
        return dict(result, message='Skill unavailable. Refresh the library and try again.', partial=True)
    result['files'] = sorted(files, key=lambda item: (item != 'SKILL.md', item.casefold(), item))
    result['partial'] = omitted
    if name not in files:
        return dict(result, message='This file is no longer available or was omitted.', partial=True)
    messages = []
    if omitted:
        messages.append('Some entries were skipped for safety, permissions or list limits.')
    try:
        raw = _read(root, name, files[name])
        if len(raw) > MAX_TEXT_BYTES:
            messages.append('This file exceeds the 200 KB text preview limit.')
        elif b'\x00' in raw:
            messages.append('This file contains binary data.')
        else:
            result['text'] = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        messages.append('This file is not UTF-8 text.')
    except OSError:
        messages.append('This file changed or could not be read. Refresh and try again.')
    result['message'] = ' '.join(messages)
    return result
