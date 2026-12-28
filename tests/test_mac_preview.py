"""Exercise Mac preview packaging without any distribution identity."""
from pathlib import Path
import plistlib
import subprocess
import sys
import tempfile
import unittest

from scripts import pack_preview


class MacPreviewTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.app = self.root/'Example Preview.app'
        self.contents = self.app/'Contents'
        self.bin = self.contents/'MacOS'
        self.bin.mkdir(parents=True)
        self.info = self.contents/'Info.plist'
        self.info.write_bytes(plistlib.dumps(dict(
            CFBundleIdentifier='org.example.preview', CFBundleExecutable='example',
            CFBundlePackageType='APPL', CFBundleVersion='1')))

    def test_an_executable_without_a_bundle_seal_is_not_a_valid_preview(self):
        # The old smoke check only needed a runnable binary and helper.
        for name in ('example', 'helper'):
            file = self.bin/name
            file.write_bytes(b'placeholder')
            file.chmod(0o755)
        with self.assertRaisesRegex(ValueError, 'resource seal'):
            pack_preview.verify_mac_bundle(self.app, 'helper')

    @unittest.skipUnless(sys.platform == 'darwin', 'Requires the macOS signing tools')
    def test_preview_seal_survives_extraction_and_covers_resources(self):
        for name in ('example', 'helper'):
            file = self.bin/name
            subprocess.run(['cc', '-x', 'c', '-', '-o', str(file)], check=True,
                           input=b'int main(void) { return 0; }\n')
        subprocess.run(['codesign', '--force', '--sign', '-', str(self.bin/'helper')], check=True)
        (self.contents/'Resources').mkdir()
        (self.contents/'Resources/example.txt').write_bytes(b'Original')
        archive = self.root/'example.zip'
        pack_preview.archive_mac_bundle(self.app, 'helper', archive)
        dest = self.root/'unpacked'
        subprocess.run(['ditto', '-x', '-k', str(archive), str(dest)], check=True)
        app = dest/self.app.name
        pack_preview.verify_mac_bundle(app, 'helper')
        (app/'Contents/Resources/example.txt').write_bytes(b'Changed')
        with self.assertRaises(subprocess.CalledProcessError):
            pack_preview.verify_mac_bundle(app, 'helper')
