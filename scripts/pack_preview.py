"""Build a portable preview without distribution keys or release artifacts."""
import argparse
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


def verify_mac_bundle(app, sidecar):
    # A linker-signed executable alone does not seal Info.plist or the resources.
    if not (app/'Contents/_CodeSignature/CodeResources').is_file():
        raise ValueError('The Mac preview is missing its bundle resource seal.')
    subprocess.run(['codesign', '--verify', '--strict', str(app/'Contents/MacOS'/sidecar)], check=True)
    subprocess.run(['codesign', '--verify', '--deep', '--strict', '--verbose=2', str(app)], check=True)


def archive_mac_bundle(app, sidecar, archive, *, personal=False):
    # PyInstaller already signs the helper ad hoc. Preserve it and seal the
    # finished preview bundle with a keyless ad hoc signature, never a release key.
    subprocess.run(['codesign', '--force', '--sign', '-', '--timestamp=none', str(app)], check=True)
    verify_mac_bundle(app, sidecar)
    subprocess.run(['ditto', '-c', '-k', '--keepParent', str(app), str(archive)], check=True)
    with tempfile.TemporaryDirectory() as temp:
        subprocess.run(['ditto', '-x', '-k', str(archive), temp], check=True)
        verify_mac_bundle(Path(temp)/app.name, sidecar)
        if personal:
            check_helper(Path(temp)/app.name/'Contents/MacOS'/sidecar, 'personal')
    print('Mac preview bundle and helper passed strict verification before and after extraction.')


def check_helper(helper, mode):
    with tempfile.TemporaryDirectory() as temp:
        home = Path(temp).resolve()
        env = dict(os.environ, HOME=temp, USERPROFILE=temp, SKILL_DESK_HOME=str(home/'ordinary'))
        for key in ('SKILL_DESK_ROOT', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME'):
            env.pop(key, None)
        if mode == 'personal':
            example = home/'.agents/skills/local-test/SKILL.md'
            example.parent.mkdir(parents=True)
            original = b'---\nname: local-test\ndescription: Disposable test.\n---\nOriginal\n'
            example.write_bytes(original)
        trial = home/('.skill-desk-personal-preview' if mode == 'personal' else '.skill-desk-preview')

        def scan(expected):
            data = subprocess.check_output([str(helper), '--once', '--no-author'], env=env, timeout=60)
            skills = json.loads(data)['skills']
            if len(skills) != expected or any(not Path(s['library']).is_relative_to(trial) for s in skills):
                raise ValueError('The preview helper did not start with its isolated library.')
            return skills

        scan(1 if mode == 'personal' else 12)
        if mode == 'personal':
            copy = trial/'.agents/skills/local-test/SKILL.md'
            if example.samefile(copy) or copy.read_bytes() != original:
                raise ValueError('The preview did not create an independent copy.')
            edited = original+b'Preview edit.\n'
            copy.write_bytes(edited)
            # Claude finishes syncing after the preview has already been used.
            synced = home/'.claude/skills/synced/demo-id/fixture/SKILL.md'
            synced.parent.mkdir(parents=True)
            content = b'---\nname: fixture\ndescription: Synthetic Claude update.\n---\nA synced instruction.\n'
            synced.write_bytes(content)
            rows = {row['name']: row for row in scan(2)}
            fixture = rows.get('fixture', {})
            if ('local-test' not in rows or fixture.get('readOnly') is not True
                    or fixture.get('source') != 'Claude synced' or fixture.get('harnesses') != ['claude']
                    or fixture.get('description') != 'Synthetic Claude update.'):
                raise ValueError('The existing preview did not discover a read-only Claude skill.')
            mirrors = list((trial/'.claude/skills/synced').glob('*/fixture/SKILL.md'))
            if (len(mirrors) != 1 or mirrors[0].samefile(synced) or mirrors[0].read_bytes() != content
                    or synced.read_bytes() != content):
                raise ValueError('The preview did not preserve an independent copy of the Claude skill.')
            if copy.read_bytes() != edited:
                raise ValueError('Refreshing Claude skills overwrote a local preview edit.')
            if example.read_bytes() != original or (home/'ordinary').exists():
                raise ValueError('The preview affected the ordinary profile.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--personal', action='store_true')
    mode = 'personal' if parser.parse_args().personal else 'preview'
    system = sys.platform
    if system not in ('darwin', 'win32', 'linux'):
        raise RuntimeError('Unsupported preview platform.')
    config = ROOT/f'src-tauri/{mode}.conf.json'
    settings = json.loads(config.read_text(encoding='utf-8'))
    name = settings['mainBinaryName']
    sidecar = Path(settings['bundle']['externalBin'][0]).name
    output = ROOT/'preview-assets'
    output.mkdir(exist_ok=True)
    subprocess.run([sys.executable, 'scripts/build_sidecar.py', '--'+mode], cwd=ROOT, check=True)
    ext = '.exe' if system == 'win32' else ''
    triple = subprocess.check_output(['rustc', '--print', 'host-tuple'], text=True).strip()
    helper = ROOT/'src-tauri/binaries'/(sidecar+'-'+triple+ext)
    check_helper(helper, mode)
    if mode == 'personal':
        # Find frozen-library incompatibilities before compiling the desktop.
        subprocess.run([sys.executable, 'scripts/smoke_personal.py'], cwd=ROOT, check=True)
    cli = ROOT/'node_modules/@tauri-apps/cli/tauri.js'
    flags = ['--bundles', 'app'] if system == 'darwin' else ['--no-bundle']
    subprocess.run(['node', str(cli), 'build', '--ci', '--config', str(config), *flags], cwd=ROOT, check=True)
    arch = 'arm64' if platform.machine().lower() in ('arm64', 'aarch64') else 'x64'
    label = dict(darwin='macOS', win32='Windows', linux='Linux')[system]
    archive = output/f'{name}-{label}-{arch}.zip'
    if system == 'darwin':
        app = TARGET/'bundle/macos'/(settings['productName']+'.app')
        archive_mac_bundle(app, sidecar, archive, personal=mode == 'personal')
    else:
        with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED) as package:
            package.write(TARGET/(name+ext), name+ext)
            package.write(helper, sidecar+ext)
            package.write(ROOT/'LICENSE', 'LICENSE')
    with zipfile.ZipFile(archive) as package:
        if package.testzip() is not None:
            raise ValueError('Corrupted preview archive.')
        for binary in (name, sidecar):
            if not any(Path(f.filename).stem == binary and f.file_size > 0 for f in package.infolist()):
                raise ValueError('Missing preview executable: '+binary)
        if mode == 'personal' and system != 'darwin':
            with tempfile.TemporaryDirectory() as temp:
                extracted = Path(package.extract(sidecar+ext, temp))
                if system == 'linux':
                    extracted.chmod(0o700)  # zipfile.extract does not restore executable bits.
                check_helper(extracted, mode)
    print(archive)


if __name__ == '__main__':
    main()
