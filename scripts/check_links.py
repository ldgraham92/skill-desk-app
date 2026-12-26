"""Verify relative file links in the app guides without making network requests."""
from pathlib import Path
import re
from urllib.parse import unquote, urlsplit

root = Path(__file__).resolve().parents[1]
broken = []
for path in sorted([*root.glob('*.md'), *(root/'docs').rglob('*.md')]):
    source = path.read_text(encoding='utf-8')
    source = re.sub(r'(?ms)^```.*?^```', '', source)
    for target in re.findall(r'(?:\]\(|(?:src|href)=")([^\s")]+)', source):
        link = urlsplit(target)
        if link.scheme or link.netloc or not link.path:
            continue
        destination = (path.parent/unquote(link.path)).resolve()
        if not destination.is_relative_to(root) or not destination.exists():
            broken.append(f'{path.relative_to(root)} -> {target}')
if broken:
    raise SystemExit('\n'.join(broken))
print('Local guide links passed.')
