"""Measure two pinned GGUF planners through the production inference functions."""
import argparse
import hashlib
import json
import math
import platform
import resource
import secrets
import socket
import statistics
import subprocess
import time
from http.client import HTTPConnection
from pathlib import Path

from serve import draft_japanese_lyrics, plan_japanese_song

MODELS = {
    'qwen2.5': '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e',
    'qwen3': '061b54daade076b5d3362dac252678d17da8c68f07560be70818cace6590cb1a',
}
SETTINGS = [
    ('変ロ長調、BPM 82', 82, 'Bb'),
    ('イ短調ではなくヘ長調。BPM 104', 104, 'F'),
    ('テンポは112ではなくBPM 88。嬰ヘ短調', 88, 'F#m'),
    ('BPM 120は避け、BPM 74。ハ長調', 74, 'C'),
    ('ト長調を避け、ホ短調。テンポは90', 90, 'Em'),
    ('嬰ハ短調、ＢＰＭ ８３', 83, 'C#m'),
]
LYRICS = [
    ('旅立ち前の喫茶店で切符とコーヒーを見つめる', ['こーひー', 'きっぷ']),
    ('港を離れる朝の短い歌詞', ['きっと', 'ぼーと']),
]


def wait_ready(process, port, alias):
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline and process.poll() is None:
        connection = HTTPConnection('127.0.0.1', port, timeout=1)
        try:
            connection.request('GET', '/v1/models')
            response = connection.getresponse()
            if response.status == 200:
                models = json.loads(response.read(65537)).get('data', [])
                if any(model.get('id') == alias for model in models) and process.poll() is None:
                    return
        except (OSError, ValueError):
            pass
        finally:
            connection.close()
        time.sleep(.25)
    raise RuntimeError('local-planner-startup-failed')


def measure(port):
    rows = []
    for brief, bpm, key in SETTINGS:
        before = time.monotonic()
        try:
            plan = plan_japanese_song(port, {'brief': brief, 'lyrics': ''})['plan']
            rows.append({'brief': brief, 'plan': plan, 'elapsedMs': round((time.monotonic()-before)*1000),
                         'match': plan['bpm'] == bpm and plan['key'] == key})
        except (OSError, ValueError) as error:
            rows.append({'brief': brief, 'match': False, 'error': str(error)})
    lyrics = []
    for instruction, required in LYRICS:
        try:
            draft = draft_japanese_lyrics(port, {'instruction': instruction, 'source': '',
                                                'requiredReadings': required, 'slots': 12})
            lyrics.append({'requiredReadings': required, 'draft': draft['draft'], 'match': True})
        except (OSError, ValueError) as error:
            lyrics.append({'requiredReadings': required, 'match': False, 'error': str(error)})
    return rows, lyrics


def run(args):
    with args.weights.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    if digest != MODELS[args.model]:
        raise ValueError('unapproved-planner-model-hash')
    if not 1024 <= args.port <= 65535:
        raise ValueError('planner-port-out-of-range')
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', args.port))
    alias = 'nova-benchmark-' + secrets.token_hex(12)
    with args.log.open('xb') as log:
        process = subprocess.Popen([
            str(args.server.resolve()), '--model', str(args.weights.resolve()), '--host', '127.0.0.1',
            '--port', str(args.port), '--alias', alias, '-c', '4096', '-t', '4', '--reasoning', 'off',
        ], stdout=log, stderr=log)
        try:
            wait_ready(process, args.port, alias)
            rows, lyrics = measure(args.port)
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
    peak = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
    times = sorted(row['elapsedMs'] for row in rows if 'elapsedMs' in row)
    return {'model': args.model, 'sha256': digest, 'bytes': args.weights.stat().st_size,
            'system': platform.system(), 'machine': platform.machine(), 'threads': 4,
            'peakRssBytes': peak if platform.system() == 'Darwin' else peak * 1024,
            'plannerMedianMs': statistics.median(times) if times else None,
            'plannerP95Ms': times[math.ceil(.95*len(times))-1] if times else None,
            'plannerCases': rows, 'mandatoryLyricCases': lyrics, 'humanQualityReviewed': False}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--model', choices=MODELS, required=True)
    parser.add_argument('--weights', type=Path, required=True)
    parser.add_argument('--server', type=Path, required=True)
    parser.add_argument('--log', type=Path, required=True)
    parser.add_argument('--port', type=int, default=18894)
    print(json.dumps(run(parser.parse_args()), ensure_ascii=False, indent=2))
