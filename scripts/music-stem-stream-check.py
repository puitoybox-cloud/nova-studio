"""Offline transport test. Substitute only the separation model and durable store."""
import os
from pathlib import Path
import subprocess
import tempfile
import sys
import threading
import wave
from http.server import HTTPServer

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools/music-audio-pipeline'))
import server as helper


def fixtures(source, directory):
    directory.mkdir()
    for i, role in enumerate(helper.STEM_NAMES):
        with wave.open(str(directory / (role + '.wav')), 'wb') as wav:
            wav.setparams((2, 2, 44100, 0, 'NONE', ''))
            # Pulses on both sides of block boundaries.
            pulse = (1024 + i * 512).to_bytes(2, 'little') * 2
            wav.writeframes((pulse + bytes(44098 * 4) + pulse) * 90)
    return directory


def check_windows():
    """Compare every sample across the FIR boundaries against a single conversion."""
    import numpy as np
    from scipy.signal import resample_poly
    with tempfile.TemporaryDirectory() as temp:
        for width in (2, 3, 4):
            src, dest = Path(temp) / 'source.wav', Path(temp) / 'dest.wav'
            frames = 147 * 3000 + 43
            samples = np.random.default_rng(40).integers(-32768, 32768, (frames, 2), dtype='<i2')
            raw = samples.astype('<i4') << (8 * (width - 2))
            with wave.open(str(src), 'wb') as writer:
                writer.setparams((2, width, 44100, 0, 'NONE', ''))
                writer.writeframes(raw.astype('<i4').view('u1').reshape(-1, 4)[:, :width].tobytes())
            helper.convert_stem_pcm(src, dest, (frames, 2, width))
            expected = resample_poly(samples.astype('float32') / 32768., 160, 147, axis=0)
            expected = np.clip(np.rint(expected * 32768), -32768, 32767).astype('<i2')
            with wave.open(str(dest), 'rb') as reader:
                assert reader.readframes(reader.getnframes()) == expected.tobytes()
    print('PASS: PCM16/24/32 windows match whole-file conversion')


if __name__ == '__main__':
    assert not helper.STRICT_BOOTSTRAP
    check_windows()
    helper.run_demucs = fixtures
    with HTTPServer(('127.0.0.1', 0), helper.Handler) as local:
        thread = threading.Thread(target=local.serve_forever, daemon=True)
        thread.start()
        try:
            subprocess.run(['node', 'scripts/music-stem-stream-check.cjs'], cwd=ROOT, check=True,
                           timeout=240, env=dict(os.environ, NOVA_TEST_PORT=str(local.server_port)))
        finally:
            local.shutdown()
            thread.join()
