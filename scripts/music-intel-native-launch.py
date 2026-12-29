"""Actual app entry/owned process acceptance on clean Intel CI; no songs edited."""
import json
import os
from pathlib import Path
import plistlib
import signal
import selectors
import socket
import subprocess
import sys
import time
import urllib.request

app = Path(sys.argv[1]).resolve(strict=True)
contents = app / 'Contents'
info = plistlib.loads((contents / 'Info.plist').read_bytes())
entry = contents / 'MacOS' / info['CFBundleExecutable']
native = str(contents / 'MacOS' / info['NOVAOriginalExecutable'])
# Reserve the existing Audio Helper port with a real listening socket. It is
# not a fake processing backend and returns no health/processing success.
legacy = socket.socket()
legacy.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
legacy.bind(('127.0.0.1', 8766)); legacy.listen(1)
try:
    child = subprocess.Popen([str(entry)], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
except BaseException:
    legacy.close()
    raise
started = time.monotonic()
owned = []
output = b''
selector = selectors.DefaultSelector()
errors = b''
for stream in (child.stdout, child.stderr):
    os.set_blocking(stream.fileno(), False)
    selector.register(stream, selectors.EVENT_READ)


def pump(timeout):
    # A descendant may inherit a pipe and keep it open after the launcher exits.
    # Only read available bytes. Never wait for EOF to report an early exit.
    global output, errors
    for key, _ in selector.select(timeout):
        try:
            chunk = os.read(key.fd, 16384)
        except BlockingIOError:
            continue
        if not chunk:
            selector.unregister(key.fileobj)
        elif key.fileobj is child.stderr:
            errors = (errors + chunk)[-4096:]
        else:
            output += chunk
            if len(output) > 16384:
                raise ValueError('Native readiness output budget')


def diagnostic(message):
    global errors
    # A pipe may still contain buffered output. Bound the read even if another
    # process has inherited the descriptor and continues writing to it.
    for _ in range(64):
        try:
            chunk = os.read(child.stderr.fileno(), 16384)
        except BlockingIOError:
            break
        if not chunk:
            break
        errors = (errors + chunk)[-4096:]
    return message + ': ' + errors.decode(errors='replace')[-4096:]


try:
    print('Waiting for the native document and packaged engine', file=sys.stderr, flush=True)
    while time.monotonic() - started < 240:
        pump(.1)
        if child.poll() is not None:
            pump(0)
            raise RuntimeError(diagnostic('App exited before native startup (exit %d)' % child.returncode))
        lines = subprocess.check_output(['/bin/ps', '-axo', 'pid=,ppid=,command='], text=True, timeout=10).splitlines()
        owned = [line.strip() for line in lines if len(line.split(None, 2)) == 3 and line.split(None, 2)[1] == str(child.pid)]
        if any(native in line for line in owned) and b'NOVA_PACKAGE_NATIVE_SAVE_API_READY\n' in output:
            with urllib.request.urlopen('http://127.0.0.1:8765/__nova_generation/status', timeout=3) as response:
                status = json.load(response)
            if not status['composer'] or not status['singer']: raise ValueError('Incomplete packaged engine')
            break
        # Drain startup messages between process samples, even on noisy launches.
        next_sample = time.monotonic() + .2
        while child.poll() is None and time.monotonic() < next_sample:
            pump(max(0, next_sample - time.monotonic()))
    else: raise TimeoutError(diagnostic('Native package startup deadline'))
    print('Native document and engine ready; requesting shutdown', file=sys.stderr, flush=True)
    child.send_signal(signal.SIGTERM)
    stop_deadline = time.monotonic() + 45
    while child.poll() is None and time.monotonic() < stop_deadline:
        pump(.1)
    if child.poll() is None:
        raise RuntimeError(diagnostic('Native save-gated exit failed: ' + output[-4096:].decode(errors='replace')))
    if child.returncode != 0:
        pump(0)
        raise RuntimeError(diagnostic('App launcher did not stop cleanly'))
    try:
        urllib.request.urlopen('http://127.0.0.1:8765/__nova_generation/status', timeout=1)
    except OSError: pass
    else: raise RuntimeError('Owned engine survived launcher shutdown')
    print(json.dumps({'app':str(app),'entry':str(entry),'nativeWrapper':native,
                      'ownedChildren':owned,'packageEngineStartup':True,
                      'nativeProcessStarted':True,'nativeDocumentLoaded':True,'nativeSaveAPIReady':True,'ownedShutdown':True,
                      'generationOrigin':'http://127.0.0.1:8765','legacyAudioPort8766Occupied':True,
                      'saveOnClose':'UNVERIFIED: signal shutdown without edits',
                      'physicalAcceptance':False}, indent=2))
finally:
    if child.poll() is None:
        child.terminate()
        try: child.wait(timeout=12)
        except subprocess.TimeoutExpired: child.kill(); child.wait()
    selector.close(); child.stdout.close(); child.stderr.close(); legacy.close()
