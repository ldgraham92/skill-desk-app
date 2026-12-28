"""Build a portable, unsigned preview alongside an already tested desktop build."""
import json
import os
import platform
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT/'src-tauri/target/release'


def main():
    system = sys.platform
    if system not in ('darwin', 'win32', 'linux'):
        raise RuntimeError('Unsupported preview platform.')
    output = ROOT/'preview-assets'
    output.mkdir(exist_ok=True)
    subprocess.run([sys.executable, 'scripts/build_sidecar.py', '--preview'], cwd=ROOT, check=True)
    ext = '.exe' if system == 'win32' else ''
    triple = subprocess.check_output(['rustc', '--print', 'host-tuple'], text=True).strip()
    helper = ROOT/'src-tauri/binaries'/('skilldesk-preview-service-'+triple+ext)
    with tempfile.TemporaryDirectory() as temp:
        env = dict(os.environ, HOME=temp, USERPROFILE=temp, SKILL_DESK_HOME=str(Path(temp)/'ordinary'))
        data = subprocess.check_output([str(helper), '--once', '--no-author'], env=env, timeout=60)
        skills = json.loads(data)['skills']
        trial = Path(temp).resolve()/'.skill-desk-preview'
        if len(skills) != 12 or any(not Path(s['library']).is_relative_to(trial) for s in skills):
            raise ValueError('The preview helper did not start with its sample library.')
    cli = ROOT/'node_modules/@tauri-apps/cli/tauri.js'
    flags = ['--bundles', 'app'] if system == 'darwin' else ['--no-bundle']
    subprocess.run(['node', str(cli), 'build', '--ci', '--config', 'src-tauri/preview.conf.json',
                    *flags], cwd=ROOT, check=True)
    machine = platform.machine().lower()
    arch = 'arm64' if machine in ('arm64', 'aarch64') else 'x64'
    label = dict(darwin='macOS', win32='Windows', linux='Linux')[system]
    archive = output/f'Skill-Desk-Preview-{label}-{arch}.zip'
    if system == 'darwin':
        app = TARGET/'bundle/macos/Skill-Desk Preview.app'
        subprocess.run(['ditto', '-c', '-k', '--keepParent', str(app), str(archive)], check=True)
    else:
        main = TARGET/('Skill-Desk-Preview'+ext)
        with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED) as package:
            package.write(main, main.name)
            package.write(helper, 'skilldesk-preview-service'+ext)
            package.write(ROOT/'LICENSE', 'LICENSE')
    with zipfile.ZipFile(archive) as package:
        if package.testzip() is not None:
            raise ValueError('Corrupted preview archive.')
        for binary in ('Skill-Desk-Preview', 'skilldesk-preview-service'):
            if not any(Path(f.filename).stem == binary and f.file_size > 0 for f in package.infolist()):
                raise ValueError('Missing preview executable: '+binary)
    print(archive)


if __name__ == '__main__':
    main()
