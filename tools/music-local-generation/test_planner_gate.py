"""Use the production HTTP host and selector with controlled inference responses."""
import hashlib
import http.client
import json
import re
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import planner_selection
import serve


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class InferenceFixture(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, payload):
        raw = json.dumps(payload).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        self.reply({'model_path': str(self.server.weights)})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        role = body['response_format']['json_schema']['name']
        request = json.loads(body['messages'][1]['content'])
        self.server.inputs.append(request)
        mode = self.server.mode
        if role == 'song_plan':
            brief = request['作曲指示']
            out = dict(bpm=120, key='C', mood='明るい', genre='pop')
            if request['参考歌詞'] == '朝の光が窓を照らす' and mode != 'wrong-plan':
                bpm, key = re.search(r'BPM (\d+)、キーは([A-G]m?)、', brief).groups()
                out.update(bpm=int(bpm), key=key)
        elif role == 'lyric_scene':
            out = dict(scene='港', action='見送る')
        elif request.get('必ずそのまま含める読み'):
            coffee = 'こーひー' in request['必ずそのまま含める読み']
            text = 'こーひーときっぷをもつ' if coffee else 'きっとぼーとみおくる'
            if mode == 'recorded':
                report = serve.ROOT / 'verification/music-planner-profile-restore-20261201.json'
                groups = json.loads(report.read_text())['observed']['qualitySamples']
                rows = next(g['rows'] for g in groups if g['model'] == 'qwen3')
                text = rows[0 if coffee else 1]['text']
            out = dict(text=text)
        else:
            a, b = re.findall('を「([^」]+)」', request['指示'])
            out = dict(text='つきがのぼる' if mode == 'echo' else a + 'が' + b)
        self.reply({'choices': [{'message': {'content': json.dumps(out)}}], 'model': self.server.name})


class GateTests(unittest.TestCase):
    def start(self, server):
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        threading.Thread(target=server.serve_forever, daemon=True).start()

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        base = Path(tmp.name)
        self.host = ThreadingHTTPServer(('127.0.0.1', 0), BaseHTTPRequestHandler)
        self.port = self.host.server_port
        self.manifest = base / 'manifest.json'
        self.state = base / 'selection.json'
        profiles, pins = {}, {}
        self.engines = {}
        for name in ('qwen2.5', 'qwen3'):
            server = ThreadingHTTPServer(('127.0.0.1', 0), InferenceFixture)
            server.weights = base / (name + '.fixture')
            server.weights.write_bytes(name.encode())
            server.inputs, server.mode, server.name = [], 'pass', name
            self.start(server)
            self.engines[name] = server
            pins[name] = digest(server.weights)
            profiles[name] = dict(port=server.server_port, weights=str(server.weights))
        override = patch.dict(planner_selection.PLANNER_WEIGHTS, pins)
        override.start()
        self.addCleanup(override.stop)
        self.manifest.write_text(json.dumps(dict(initial='qwen2.5', profiles=profiles)))
        self.reset_host()
        self.start(self.host)

    def reset_host(self):
        self.selector = planner_selection.PlannerSelection(self.manifest, self.state, serve.ROOT, self.port)
        options = SimpleNamespace(planner_selection=self.selector, weights=None, sinsy=None)
        self.host.RequestHandlerClass = serve.handler(options, self.port, 'fixture')

    def post(self, **request):
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=10)
        try:
            connection.request('POST', '/__nova_generation/planner-switch', json.dumps(request),
                               {'Origin': f'http://127.0.0.1:{self.port}', 'X-Nova-Generation': 'fixture'})
            response = connection.getresponse()
            return response.status, json.load(response)
        finally:
            connection.close()

    def test_updated_manifest_default_does_not_erase_checked_rollback(self):
        self.assertEqual(self.post(expected='qwen2.5', target='qwen3')[0], 200)
        manifest = json.loads(self.manifest.read_text())
        manifest['initial'] = 'qwen3'
        self.manifest.write_text(json.dumps(manifest))
        self.reset_host()
        self.assertEqual(self.post(expected='qwen3', restore=True)[0], 200)
        self.assertEqual(self.selector.active(), 'qwen2.5')

    def test_active_profile_name_cannot_authorize_new_weights(self):
        self.assertEqual(self.post(expected='qwen2.5', target='qwen3')[0], 200)
        before = digest(self.state)
        active = self.engines['qwen3'].weights
        active.write_text('untested revision')
        planner_selection.PLANNER_WEIGHTS['qwen3'] = digest(active)
        with self.assertRaisesRegex(ValueError, 'active-revision-changed'):
            self.reset_host()
        self.assertEqual(digest(self.state), before)

    def test_changed_pin_is_not_a_rollback_destination(self):
        self.assertEqual(self.post(expected='qwen2.5', target='qwen3')[0], 200)
        old = self.engines['qwen2.5'].weights
        old.write_text('changed revision')
        planner_selection.PLANNER_WEIGHTS['qwen2.5'] = digest(old)
        self.reset_host()
        self.assertEqual(self.post(expected='qwen3', restore=True)[0], 422)
        self.assertEqual(self.selector.active(), 'qwen3')

    def test_old_rollback_pointer_cannot_reenable_a_failed_upgrade(self):
        self.state.write_text(json.dumps(dict(active='qwen2.5', previous='qwen3')))
        self.reset_host()
        self.assertEqual(self.post(expected='qwen2.5', restore=True),
                         (422, dict(error='planner-previous-profile-unavailable')))
        self.assertEqual(self.selector.active(), 'qwen2.5')

    def test_rejection_activation_restart_rollback(self):
        old, new = 'qwen2.5', 'qwen3'
        candidate = self.engines[new]
        for mode, reason in [('recorded','lyric'), ('wrong-plan','settings'), ('echo','lyric')]:
            candidate.mode = mode
            self.assertEqual(self.post(expected=old, target=new),
                             (422, {'error': f'planner-{reason}-fixture-failed'}))
            self.assertFalse(self.state.exists())
            self.assertEqual(self.selector.active(), old)
        self.assertFalse(self.engines[old].inputs)
        candidate.mode = 'pass'
        self.assertEqual(self.post(expected=old, target=new), (200, dict(active=new, previous=old)))
        self.reset_host()
        self.assertEqual(self.selector.active(), new)
        self.assertEqual(self.post(expected=new, restore=True), (200, dict(active=old, previous=new)))
        self.reset_host()
        previous = digest(self.state)
        candidate.mode = 'echo'
        self.assertEqual(self.post(expected=old, target=new), (422, dict(error='planner-lyric-fixture-failed')))
        self.reset_host()
        self.assertEqual(self.post(expected=old, restore=True), (422, dict(error='planner-previous-profile-unavailable')))
        candidate.weights.write_text('replaced')
        self.assertEqual(self.post(expected=old, target=new), (422, dict(error='unapproved-planner-model-hash')))
        self.assertEqual(digest(self.state), previous)
        self.assertEqual(self.selector.active(), old)
