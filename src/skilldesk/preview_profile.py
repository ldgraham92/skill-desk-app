"""Shared isolation for the two opt-in preview helpers, before app imports."""
import os
from pathlib import Path
import stat

snapshot = None


def verify_tree(home):
    """Reject linked profile files on every launch, before opening any state."""
    def check(path):
        info = path.lstat()
        if (stat.S_ISLNK(info.st_mode) or getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
                or not stat.S_ISDIR(info.st_mode) and (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1)):
            raise ValueError('The preview profile cannot contain linked files or folders.')

    def fail(error):
        raise error

    check(home)
    for folder, directories, files in os.walk(home, onerror=fail):
        for name in directories + files:
            check(Path(folder)/name)


def activate(home, counts=None):
    global snapshot
    snapshot = counts
    for key in ('SKILL_DESK_ROOT', 'SKILL_DESK_TEST_MODE', 'SKILL_DESK_NATIVE_TEST_REPORT'):
        os.environ.pop(key, None)
    os.environ.update(HOME=str(home), USERPROFILE=str(home), SKILL_DESK_HOME=str(home/'state'),
                      SKILL_DESK_PREVIEW='1', SKILL_DESK_NO_AUTHOR='1',
                      CODEX_HOME=str(home/'.codex'), CLAUDE_CONFIG_DIR=str(home/'.claude'),
                      XDG_CONFIG_HOME=str(home/'.config'), XDG_DATA_HOME=str(home/'.local/share'),
                      XDG_CACHE_HOME=str(home/'.cache'))
