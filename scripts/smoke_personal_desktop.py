"""Launch the actual portable archive with an isolated home and no real agent calls."""
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import tempfile
import time
import zipfile

import psutil

from smoke_personal import main as check_transfers

ROOT = Path(__file__).resolve().parents[1]


def launch_bundle(bundle, executable, environment):
    # Launch Services uses its own environment. Explicitly pass only the
    # disposable test settings, never the runner's credentials.
    args = ['open', '-n']
    for name, value in environment.items():
        args.extend(['--env', f'{name}={value}'])
    subprocess.run([*args, str(bundle)], check=True, timeout=30)
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        for process in psutil.process_iter(['exe']):
            if process.info['exe'] == str(executable):
                return process
        time.sleep(.25)
    raise TimeoutError('Launch Services did not start the extracted Mac app.')


def start(executable, home, bundle=None):
    root = home/'.agents/skills'
    sample = root/'local-smoke/SKILL.md'
    sample.parent.mkdir(parents=True)
    original = b'---\nname: local-smoke\ndescription: Check the portable desktop.\n---\nSynthetic.\n'
    sample.write_bytes(original)
    report = home/'.skill-desk-personal-preview'
    env = dict(HOME=str(home), USERPROFILE=str(home), SKILL_DESK_ROOT=str(root),
               SKILL_DESK_HOME=str(home/'ordinary'), SKILL_DESK_NO_AUTHOR='1',
               SKILL_DESK_LOOPBACK_ONLY='1', XDG_DATA_HOME=str(home/'data'),
               XDG_CONFIG_HOME=str(home/'config'), XDG_CACHE_HOME=str(home/'cache'))
    if bundle:
        app = launch_bundle(bundle, executable, env)
    else:
        app = psutil.Popen([str(executable)], env={**os.environ, **env}, cwd=home)

    def running():
        return app.is_running() if bundle else app.poll() is None

    try:
        deadline = time.monotonic() + 65
        while not (report/'state/Cache/sync.lock').exists():
            if not running():
                raise RuntimeError('Preview closed during launch.')
            if time.monotonic() >= deadline:
                raise TimeoutError('The preview did not start its own service.')
            time.sleep(.25)
        time.sleep(4)
        assert running(), 'Preview exited unexpectedly.'
        helper = executable.with_name('skilldesk-personal-service' + executable.suffix)
        assert any(Path(child.exe()) == helper for child in app.children()), 'Missing bundled helper.'
        assert json.loads((report/'snapshot.json').read_bytes())['copied'] == 1
        working = report/'.agents/skills/local-smoke/SKILL.md'
        assert not sample.samefile(working) and working.read_bytes() == original
        assert not (home/'ordinary').exists()
        print('Portable desktop started with a separate service, one local skill and independent state.')
    finally:
        # Only shut down the test application and its own descendants.
        children = app.children(recursive=True) if running() else []
        if running():
            app.terminate()
            try:
                app.wait(timeout=10)
            except (psutil.TimeoutExpired, subprocess.TimeoutExpired):
                app.kill()
                app.wait(timeout=10)
        _, alive = psutil.wait_procs(children, timeout=8)
        for process in alive:
            try:
                process.kill()
            except psutil.NoSuchProcess:
                pass
        psutil.wait_procs(alive, timeout=4)
    assert sample.read_bytes() == original


def main():
    with tempfile.TemporaryDirectory(prefix='personal-desktop-') as temp:
        stage = Path(temp).resolve()
        home = stage/'home'
        if sys.platform == 'darwin':
            arch = 'arm64' if platform.machine() == 'arm64' else 'x64'
            archive = ROOT/f'preview-assets/Skill-Desk-Personal-macOS-{arch}.zip'
            subprocess.run(['ditto', '-x', '-k', str(archive), str(stage)], check=True)
            bundle = stage/'Skill-Desk Personal Preview.app'
            binary = bundle/'Contents/MacOS/Skill-Desk-Personal'
        else:
            windows = sys.platform == 'win32'
            ext = '.exe' if windows else ''
            label = 'Windows' if windows else 'Linux'
            archive = ROOT/f'preview-assets/Skill-Desk-Personal-{label}-x64.zip'
            with zipfile.ZipFile(archive) as package:
                for filename in ('Skill-Desk-Personal', 'skilldesk-personal-service'):
                    file = Path(package.extract(filename+ext, stage))
                    file.chmod(0o700)
            binary = stage/('Skill-Desk-Personal'+ext)
        start(binary, home)
        if sys.platform == 'darwin':
            start(binary, stage/'launch-services-home', bundle)
            print('Launch Services opened the extracted Mac preview with an independent copy.')
            check_transfers(binary.with_name('skilldesk-personal-service'))
            print('Both transfers passed using the helper inside the extracted Mac app.')


if __name__ == '__main__':
    main()
