"""Send one reviewed export to two independent frozen personal previews over loopback."""
from contextlib import ExitStack
import hashlib
import os
from pathlib import Path
import tempfile
import urllib.request

from smoke_nearby import Instance, ROOT


NAME = 'nearby-smoke'
FILES = {
    'SKILL.md': b'---\nname: nearby-smoke\ndescription: Local preview check\n---\nRead [notes](notes.md).\n',
    'notes.md': 'Synthetic café notes.'.encode('utf-8'),
    'refs/example.bin': b'\x00\xff\x80',
}


def files_in(folder):
    return {p.relative_to(folder).as_posix(): p.read_bytes()
            for p in folder.rglob('*') if p.is_file()}


class Personal(Instance):
    def __init__(self, home, sender=False, binary=None):
        self.home = home
        original = home/'.agents/skills'
        original.mkdir(parents=True)
        if sender:
            for name, content in FILES.items():
                file = original/NAME/name
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_bytes(content)
        (home/'state').mkdir()
        (home/'state/preferences.json').write_bytes(b'{"theme":"dark"}')
        self.before = files_in(home)
        self.profile = home/'.skill-desk-personal-preview'
        self.root = self.profile/'.agents/skills'
        env = dict(os.environ, HOME=str(home), USERPROFILE=str(home), SKILL_DESK_HOME=str(home/'state'),
                   CLAUDE_CONFIG_DIR=str(home/'.claude'), CODEX_HOME=str(home/'.codex'),
                   XDG_CONFIG_HOME=str(home/'.config'), XDG_DATA_HOME=str(home/'.local/share'),
                   XDG_CACHE_HOME=str(home/'.cache'), LOCALAPPDATA=str(home/'AppData/Local'),
                   APPDATA=str(home/'AppData/Roaming'), SKILL_DESK_LOOPBACK_ONLY='1')
        env.pop('SKILL_DESK_ROOT', None)
        if binary is None:
            binary = ROOT/'dist'/('skilldesk-personal-service.exe' if os.name == 'nt' else 'skilldesk-personal-service')
        self.launch([str(binary), '--desktop', '--port', '0'], env)

    def check_originals(self):
        outside = {name: data for name, data in files_in(self.home).items()
                   if not name.startswith(self.profile.name + '/')}
        assert outside == self.before, 'The source home changed during the preview.'


def transfer(sender, receiver, export):
    receiving = receiver.post('nearby-start', {'mode': 'receive'})
    sending = sender.post('nearby-start', {'mode': 'send'})
    for state in (sending, receiving):
        assert state['addresses'] == [f"127.0.0.1:{state['port']}"]
    address = receiving['addresses'][0]
    found = sender.post('nearby-probe', {'address': address})
    peer, = [p for p in found['peers'] if p['id'] == found['selectedPeer']]
    assert peer['ip'] == '127.0.0.1' and peer['port'] == receiving['port']
    assert peer['code'] == receiving['code']
    sender.post('nearby-send', {'peer': peer['id'], 'pin': receiving['pin'],
                                'confirmed': True, 'export': export['export']})
    offer = receiver.phase('offered')['incoming']
    assert offer['ip'] == '127.0.0.1' and offer['size'] == export['bytes']
    assert not list(receiver.root.iterdir()), 'Installed before acceptance.'
    receiver.post('nearby-decide', {'id': offer['id'], 'accept': True})
    receiver.phase('received')
    sender.phase('sent')
    assert not list(receiver.root.iterdir()), 'Installed before review.'
    preview = receiver.post('nearby-preview', {'target': 'shared'})
    assert not receiver.post('nearby-status')['active']
    assert Path(preview['destination']) == receiver.root
    candidate, = preview['candidates']
    assert candidate['name'] == NAME and not candidate['conflict']
    assert set(candidate['files']) == set(FILES)
    assert not list(receiver.root.iterdir()), 'Review installed a skill without approval.'
    result = receiver.post('install', {'draft': preview['draft'], 'candidate': candidate['candidate'],
                                       'reviewDigest': candidate['treeDigest']})
    assert result['installed'] == NAME and Path(result['root']) == receiver.root
    receiver.post('discard', {'draft': preview['draft']})
    assert files_in(receiver.root/NAME) == FILES
    sender.post('nearby-stop')
    assert not sender.post('nearby-status')['active']


def check_editor(instance):
    """Use the exact packaged helper and synthetic personal copy on each platform."""
    for asset in ('sleeves.js', 'sleeve-covers.js', 'sleeve-icons.js', 'sleeve-editor.js',
                  'sleeves.css', 'sleeve-covers.css', 'sleeve-editor.css', 'inter-latin.woff2', 'sleeves.webp'):
        with urllib.request.urlopen(instance.url + '/' + asset, timeout=10) as response:
            assert response.read() == (ROOT / 'web' / asset).read_bytes(), asset
    fields = instance.post('workbench', dict(op='editor-open', id=NAME, mode='copy'))
    fields.update(target='shared', body=fields['body'] + 'Check the desktop preview.\n')
    instance.post('workbench', dict(op='editor-save', **fields))
    staged = instance.post('workbench', dict(op='editor-preview', **fields))
    target = instance.root / fields['name']
    assert not target.exists()
    candidate, = staged['candidates']
    instance.post('install', dict(draft=staged['draft'], candidate=candidate['candidate'],
                                  reviewDigest=candidate['treeDigest']))
    assert b'Check the desktop preview.' in (target / 'SKILL.md').read_bytes()
    assert (target / 'notes.md').read_bytes() == FILES['notes.md']
    assert (target / 'refs/example.bin').read_bytes() == FILES['refs/example.bin']
    instance.post('workbench', dict(op='editor-delete', id=NAME, mode='copy'))
    print('Packaged editor staged a separate copy and preserved its supporting files.')


def main(binary=None):
    # Never route local controller requests through a configured network proxy.
    urllib.request.install_opener(urllib.request.build_opener(urllib.request.ProxyHandler({})))
    with tempfile.TemporaryDirectory(prefix='personal-smoke-') as tmp:
        parent = Path(tmp).resolve()
        instances = []
        with ExitStack() as stack:
            for label in ('sender', 'first', 'second'):
                instance = Personal(parent/label, sender=label == 'sender', binary=binary)
                stack.callback(instance.close)
                instances.append(instance)
            sender, first, second = instances
            assert files_in(sender.root/NAME) == FILES
            assert not (sender.root/NAME/'SKILL.md').samefile(sender.home/'.agents/skills'/NAME/'SKILL.md')
            export = sender.post('package-export', {'ids': [NAME]})
            item, = export['manifest']['skills']
            assert item['name'] == NAME
            assert item['files'] == {name: hashlib.sha256(data).hexdigest() for name, data in FILES.items()}
            transfer(sender, first, export)
            assert not list(second.root.iterdir())
            transfer(sender, second, export)
            check_editor(sender)
        for instance in instances:
            assert instance.process.returncode == 0
            instance.check_originals()
            assert files_in(instance.root/NAME) == FILES
    print('Personal previews passed both reviewed transfers. Source homes stayed unchanged.')


if __name__ == '__main__':
    main()
