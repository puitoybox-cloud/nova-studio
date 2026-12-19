"""Optional Intel companion. Never install packages or terminate another listener."""
import os
from pathlib import Path
import socket
import subprocess


def start(code, home):
    bundle = code / 'audio_helper'
    installed = home / 'Library/Application Support/Nova Music Audio Helper/pipeline'
    python = installed / '.venv/bin/python'
    try:
        if os.environ.get('NOVA_TRUSTED_MANIFEST_PATH') or not python.is_file():
            return None
        if not (bundle / 'server.py').is_file():
            return None
        for folder in (installed, installed / '.venv', python.parent):
            info = folder.stat()
            if folder.is_symlink() or info.st_uid != os.getuid() or info.st_mode & 0o022:
                return None
        if (installed / 'requirements.txt').read_bytes() != (bundle / 'requirements.txt').read_bytes():
            return None
        with socket.socket() as probe:
            probe.bind(('127.0.0.1', 8766))
        # The child remains in the engine's process group for native shutdown.
        # Recheck the import set before binding, including on a partial install.
        bootstrap = """import importlib.util,runpy,sys
if not all(importlib.util.find_spec(p) for p in ('basic_pitch','mido','soundfile','numpy','demucs','librosa')):
    sys.exit(2)
runpy.run_path(sys.argv[1], run_name='__main__')
"""
        env = dict(HOME=str(home), PATH='/usr/bin:/bin:/usr/sbin:/sbin', HF_HUB_OFFLINE='1')
        return subprocess.Popen([str(python), '-I', '-B', '-c', bootstrap, str(bundle / 'server.py')],
                                cwd=installed, env=env, stdin=subprocess.DEVNULL,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except OSError:
        return None


def stop(child):
    if child is None or child.poll() is not None:
        return
    child.terminate()
    try:
        child.wait(timeout=1)
    except subprocess.TimeoutExpired:
        child.kill()
        child.wait()
