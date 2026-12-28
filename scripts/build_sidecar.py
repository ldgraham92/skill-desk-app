"""Build a self-contained service for the current OS/architecture."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
ROOT = Path(__file__).resolve().parent.parent
os.chdir(ROOT)
parser = argparse.ArgumentParser(description=__doc__)
modes = parser.add_mutually_exclusive_group()
modes.add_argument('--preview', action='store_true', help='Freeze the isolated sample helper')
modes.add_argument('--personal', action='store_true', help='Freeze the personal working-copy helper')
args = parser.parse_args()
if args.personal:
    name, entry = 'skilldesk-personal-service', 'scripts/personal_service.py'
elif args.preview:
    name, entry = 'skilldesk-preview-service', 'scripts/preview_service.py'
else:
    name, entry = 'skilldesk-service', 'scripts/skill_desk.py'
triple = subprocess.check_output(['rustc', '--print', 'host-tuple'], text=True).strip()
resources = [(name, name) for name in ('licenses', 'web')]
resources.extend([(name, '.') for name in ('LICENSE', 'PSTACK-LICENSE.txt')])
resources.extend(('node_modules/qr/'+asset, 'node_modules/qr') for asset in ('index.js', 'decode.js', 'LICENSE-MIT'))
data = [arg for source, target in resources for arg in ('--add-data', source+os.pathsep+target)]
subprocess.run([sys.executable, '-m', 'PyInstaller', '--noconfirm', '--clean', '--onefile', '--name', name,
                '--collect-submodules', 'watchdog', '--paths', str(ROOT/'src'), *data, entry], check=True)
ext = '.exe' if sys.platform == 'win32' else ''
target = ROOT/'src-tauri/binaries'/f'{name}-{triple}{ext}'
target.parent.mkdir(parents=True, exist_ok=True)
shutil.copy2(ROOT/'dist'/f'{name}{ext}', target)
print(target)
