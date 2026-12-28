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
parser.add_argument('--preview', action='store_true', help='Freeze the isolated sample helper')
preview = parser.parse_args().preview
name = 'skilldesk-preview-service' if preview else 'skilldesk-service'
entry = 'scripts/preview_service.py' if preview else 'scripts/skill_desk.py'
triple = subprocess.check_output(['rustc', '--print', 'host-tuple'], text=True).strip()
subprocess.run([sys.executable, '-m', 'PyInstaller', '--noconfirm', '--clean', '--onefile', '--name', name, '--collect-submodules', 'watchdog', '--paths', str(ROOT/'src'), '--add-data', f'LICENSE{os.pathsep}.', '--add-data', f'licenses{os.pathsep}licenses', '--add-data', f'PSTACK-LICENSE.txt{os.pathsep}.', '--add-data', f'web{os.pathsep}web', entry], check=True)
ext = '.exe' if sys.platform == 'win32' else ''
target = ROOT/'src-tauri/binaries'/f'{name}-{triple}{ext}'
target.parent.mkdir(parents=True, exist_ok=True)
shutil.copy2(ROOT/'dist'/f'{name}{ext}', target)
print(target)
