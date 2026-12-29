"""Real file assembly guards; fixtures never establish Mac execution acceptance."""
import hashlib
import json
from pathlib import Path
import plistlib
import subprocess
import sys
import tempfile
import unittest
from build_intel_app import files_manifest, check_models, runtime_notices


class Assembly(unittest.TestCase):
    def test_manifest_hashes_actual_bytes_and_executable_mode(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); (root / 'binary').write_bytes(b'actual'); (root / 'binary').chmod(0o755)
            row = files_manifest(root)[0]
            self.assertEqual(row['sha256'], hashlib.sha256(b'actual').hexdigest())
            self.assertEqual(row['byteLength'], 6); self.assertTrue(row['executable'])
            (root / 'binary').write_bytes(b'changed')
            self.assertNotEqual(row['sha256'], files_manifest(root)[0]['sha256'])

    def test_symlink_escape_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); (root / 'escape').symlink_to('/etc/passwd')
            with self.assertRaises(ValueError): files_manifest(root)

    def test_model_placeholder_cannot_pass(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); (root / 'weights').mkdir(); (root / 'weights/model_base.onnx').write_bytes(b'fixture')
            with self.assertRaises(ValueError): check_models(root)

    def test_license_missing_unknown_and_target_mismatch_fail(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); source = root / 'source'; source.mkdir()
            m = {'target_triple':'x86_64-apple-darwin','python_version':'3.12.15',
                 'license_path':'licenses/LICENSE.txt','licenses':['Python-2.0'],
                 'build_info':{'extensions':{}}}
            (source / 'PYTHON.json').write_text(json.dumps(m))
            with self.assertRaises(FileNotFoundError): runtime_notices(source, root / 'notice1')
            m['licenses'] = ['UNKNOWN']; (source / 'PYTHON.json').write_text(json.dumps(m))
            with self.assertRaises(ValueError): runtime_notices(source, root / 'notice2')
            m['target_triple'] = 'aarch64-apple-darwin'; (source / 'PYTHON.json').write_text(json.dumps(m))
            with self.assertRaises(ValueError): runtime_notices(source, root / 'notice3')


class LaunchDiagnostics(unittest.TestCase):
    """Exercise only failure paths. These fixtures must never pass app acceptance."""
    def check_failed_entry(self, command):
        with tempfile.TemporaryDirectory() as tmp:
            app = Path(tmp) / "Music Studio.app"
            folder = app / "Contents" / "MacOS"
            folder.mkdir(parents=True)
            (folder.parent / "Info.plist").write_bytes(plistlib.dumps({
                "CFBundleExecutable": "entry", "NOVAOriginalExecutable": "native"}))
            launcher = folder / "entry"
            launcher.write_text("#!/bin/sh\n" + command + "\necho 'test startup failure' >&2\nexit 7\n")
            launcher.chmod(0o755)
            script = Path(__file__).resolve().parents[2] / "scripts" / "music-intel-native-launch.py"
            result = subprocess.run([sys.executable, str(script), str(app)], capture_output=True,
                                    timeout=8, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("App exited before native startup (exit 7)", result.stderr)
            self.assertIn("test startup failure", result.stderr)
            self.assertLess(len(result.stderr), 8192)

    def test_launch_reports_failure_while_descendant_holds_error_pipe(self):
        # The temporary directory goes away at test exit, releasing the helper.
        self.check_failed_entry(
            'd=$(dirname "$0"); (i=0; while [ -d "$d" ] && [ $i -lt 12 ]; '
            'do sleep 1; i=$((i+1)); done) >/dev/null &')

    def test_launch_drains_large_errors_and_keeps_only_the_tail(self):
        self.check_failed_entry("dd if=/dev/zero bs=1024 count=512 1>&2 2>/dev/null")


if __name__ == '__main__': unittest.main()
