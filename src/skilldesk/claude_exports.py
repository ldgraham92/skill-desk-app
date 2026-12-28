"""Convert explicitly selected Claude exports into one local, reviewable package."""
import base64
import io
from pathlib import Path
import re
import stat
import tempfile
import unicodedata
import zipfile
import zlib

import yaml

from .skill_packages import MAX_BYTES, MAX_FILES, export_package, portable_path

MAX_SKILLS = 30
MAX_FILE_BYTES = 10_000_000
_NATIVE = 'Open Skill-Desk packages separately using Share skills → Import package.'
_PRIVATE = {
    '.git', '.env', '.envrc', '.ssh', '.aws', '.gnupg', '.netrc', '.npmrc', '.pypirc',
    '.credentials', 'credentials.json', 'auth.json', '.secrets', 'secrets.json',
    'id_rsa', 'id_ed25519',
}


def _safe_path(name):
    path = portable_path(name)
    for part in path.parts:
        # Check wrappers too, including Windows device names with a suffix.
        key = part.casefold()
        device = key.partition('.')[0].rstrip(' ')
        if (device in {'con', 'prn', 'aux', 'nul', 'conin$', 'conout$', 'clock$'}
                or re.fullmatch(r'(?:com|lpt)[0-9¹²³]', device)):
            raise ValueError('Choose files and skill names without reserved Windows names.')
        if key in _PRIVATE or key.startswith('.env.') or key.endswith(('.pem', '.key', '.p12', '.pfx')):
            raise ValueError('Leave credentials and version control files out of the export.')
    return path


def _selection(item, remaining):
    if (not isinstance(item, dict) or not isinstance(item.get('name'), str)
            or not isinstance(item.get('data'), str)):
        raise ValueError('Choose an exported ZIP, .skill archive or Markdown file.')
    name = _safe_path(item['name'])
    if name.name.casefold().endswith('.skilldesk.zip'):
        raise ValueError(_NATIVE)
    kind = name.suffix.casefold()
    if len(name.parts) != 1 or kind not in {'.zip', '.skill', '.md'}:
        raise ValueError('Choose an exported ZIP, .skill archive or Markdown file.')
    if kind == '.md' and len(item['data']) > 4 * ((MAX_FILE_BYTES + 2) // 3):
        raise ValueError('Each file must be at most 10 MB.')
    if len(item['data']) > 4 * ((remaining + 2) // 3):
        raise ValueError('Choose exports totaling up to 100 MB.')
    try:
        raw = base64.b64decode(item['data'], validate=True)
    except ValueError as error:
        raise ValueError('Could not read the selected file. Select it again.') from error
    if not raw or len(raw) > remaining:
        raise ValueError('Choose nonempty exports totaling up to 100 MB.')
    return kind, raw


def _groups(infos):
    """Validate all names first. Only the outermost SKILL.md defines a skill."""
    explicit, paths, members = set(), {}, {}
    for info in infos:
        path = _safe_path(info.filename.removesuffix('/'))
        directory = info.is_dir()
        if path.as_posix().casefold() == 'manifest.json':
            raise ValueError(_NATIVE)
        mode = stat.S_IFMT(info.external_attr >> 16)
        if (info.orig_filename != info.filename or info.flag_bits & 1
                or info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
                or info.external_attr & stat.FILE_ATTRIBUTE_REPARSE_POINT
                or mode not in (0, stat.S_IFDIR if directory else stat.S_IFREG)
                or directory and info.file_size):
            raise ValueError('Choose an unencrypted ZIP with ordinary files and folders, without links.')
        if path in explicit:
            raise ValueError('The export contains duplicate paths.')
        explicit.add(path)
        # Include implicit directories so a file cannot shadow a parent, even
        # when the destination filesystem folds case or Unicode spellings.
        for node in (path, *path.parents):
            key = unicodedata.normalize('NFC', node.as_posix()).casefold()
            entry = (node, directory or node != path)
            if paths.setdefault(key, entry) != entry:
                raise ValueError('The export contains conflicting filenames or folders.')
            if len(paths) > 2 * MAX_FILES + 1:
                raise ValueError('Choose an export with fewer nested folders.')
        if not directory:
            members[path] = info

    roots = {path.parent for path in members if path.name == 'SKILL.md'}
    outer = sorted(root for root in roots if roots.isdisjoint(root.parents))
    if not outer:
        raise ValueError('No SKILL.md found. Choose a complete exported skill.')
    # Reject the reserved layout even if a Skill-Desk manifest was removed.
    if any(re.fullmatch(r'skills/[0-9]+', root.as_posix(), re.I) for root in outer):
        raise ValueError(_NATIVE)
    if len(outer) > MAX_SKILLS:
        raise ValueError('Choose up to 30 skills at a time.')
    if len({root.parent for root in outer}) != 1:
        raise ValueError('Select separate exports or a ZIP with sibling skill folders.')
    groups = {root: [] for root in outer}
    for path, info in members.items():
        root = next((p for p in path.parents if p in groups), None)
        if root is None:
            raise ValueError('The ZIP has files outside its skill folders. Export the skills separately.')
        groups[root].append((path.relative_to(root), info))
    return groups.values()


def _unpack(raw, base, entries, remaining_bytes, remaining_files):
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        infos = archive.infolist()
        size = sum(info.file_size for info in infos)
        if len(infos) > remaining_files or size > remaining_bytes:
            raise ValueError('Expanded exports exceed 100 MB or 10,000 entries.')
        groups = _groups(infos)
        if len(entries) + len(groups) > MAX_SKILLS:
            raise ValueError('Choose up to 30 skills at a time.')
        for group in groups:
            if len(group) > 1000 or sum(info.file_size for _, info in group) > 30_000_000:
                raise ValueError('Choose skills with up to 1,000 files and 30 MB each.')
            folder = base/str(len(entries))
            for path, info in group:
                if info.file_size > MAX_FILE_BYTES:
                    raise ValueError('Each file must be at most 10 MB.')
                target = folder.joinpath(*path.parts)
                target.parent.mkdir(parents=True, exist_ok=True)
                data = archive.read(info)
                if len(data) != info.file_size:
                    raise ValueError('A file in this export is incomplete. Download the archive again.')
                with target.open('xb') as output:
                    output.write(data)
                if (info.external_attr >> 16) & 0o111:
                    target.chmod(0o700)
            entries.append(dict(folder=folder, harnesses=['claude']))
        return size, len(infos)


def claude_package(files):
    """Read uploaded bytes only. All previews and installs use the normal package importer."""
    if not isinstance(files, list) or not 1 <= len(files) <= MAX_SKILLS:
        raise ValueError('Choose between 1 and 30 Claude export files.')
    entries = []
    uploaded = expanded = count = 0
    with tempfile.TemporaryDirectory(prefix='skilldesk-claude-') as tmp:
        base = Path(tmp)
        for item in files:
            kind, raw = _selection(item, MAX_BYTES - uploaded)
            uploaded += len(raw)
            if kind == '.md':
                if len(entries) >= MAX_SKILLS or count >= MAX_FILES:
                    raise ValueError('Choose up to 30 skills and 10,000 files.')
                if len(raw) > MAX_FILE_BYTES or len(raw) + expanded > MAX_BYTES:
                    raise ValueError('Choose files up to 10 MB each and 100 MB in total.')
                folder = base/str(len(entries))
                folder.mkdir()
                (folder/'SKILL.md').write_bytes(raw)
                entries.append(dict(folder=folder, harnesses=['claude']))
                size, number = len(raw), 1
            else:
                try:
                    size, number = _unpack(raw, base, entries, MAX_BYTES - expanded, MAX_FILES - count)
                except (zipfile.BadZipFile, EOFError, zlib.error, NotImplementedError) as error:
                    raise ValueError('The export could not be read. Choose a valid ZIP or .skill archive.') from error
            expanded += size
            count += number

        # The existing exporter checks frontmatter, references, names, portable
        # paths and credentials, and builds a fresh checksum for every file.
        try:
            package = export_package(entries)
        except (UnicodeError, yaml.YAMLError, RecursionError) as error:
            raise ValueError('Check that each skill uses UTF-8 Markdown and valid YAML metadata.') from error
        names = [_safe_path(skill['name']) for skill in package['manifest']['skills']]
        if len(names) != len(set(names)):
            raise ValueError('Two exports use the same skill name. Review them separately.')
        return package
