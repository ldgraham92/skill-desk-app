"""Convert a single browser-selected folder into the regular reviewable package."""
import base64
from pathlib import Path
import tempfile

from .skill_packages import export_package, portable_path


def folder_package(files):
    """Only uploaded bytes are read. Never open paths on the client's filesystem."""
    if not isinstance(files, list) or not 1 <= len(files) <= 1000:
        raise ValueError('Choose a folder with 1 to 1,000 files.')
    with tempfile.TemporaryDirectory(prefix='skilldesk-folder-') as tmp:
        root = Path(tmp)
        total = 0
        for item in files:
            if (not isinstance(item, dict) or not isinstance(item.get('path'), str)
                    or not isinstance(item.get('data'), str)):
                raise ValueError('Expected a relative filename and encoded file contents.')
            path = portable_path(item['path'])
            if any(part.casefold() == '.git' for part in path.parts):
                raise ValueError('Leave version control files out of a skill.')
            if len(item['data']) > 13_333_336:
                raise ValueError('Each file must be at most 10 MB.')
            data = base64.b64decode(item['data'], validate=True)
            total += len(data)
            if len(data) > 10_000_000 or total > 30_000_000:
                raise ValueError('Choose files up to 10 MB each and 30 MB in total.')
            target = root.joinpath(*path.parts)
            if target.exists():
                raise ValueError('The folder has duplicate or conflicting paths.')
            try:
                target.parent.mkdir(parents=True, exist_ok=True)
                with target.open('xb') as stream:
                    stream.write(data)
            except (FileExistsError, NotADirectoryError, IsADirectoryError) as exc:
                raise ValueError('The folder has duplicate or conflicting paths.') from exc
        if not (root / 'SKILL.md').is_file():
            raise ValueError('Choose a skill folder with SKILL.md at its top level.')
        # Reuse normal package checks for metadata, references, portable paths,
        # credential files and checksums. The caller still stages a preview.
        return export_package([{'folder': root}])
