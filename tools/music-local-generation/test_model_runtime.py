"""Cache lifecycle/integrity regressions. Fake sessions are not real ONNX proof."""
import hashlib
import json
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch
import model_runtime as runtime


class RuntimeTests(unittest.TestCase):
    @staticmethod
    def session(path, **_):
        base = Path(path).name == 'model_base.onnx'
        def fields(names):
            return [SimpleNamespace(name=name, type='tensor(float)', shape=['batch', 16, 'seq', 64])
                    for name in names]
        return SimpleNamespace(
            get_inputs=lambda: fields(['x', 'past_key_values.0.key'] + ([] if base else ['hidden'])),
            get_outputs=lambda: fields(['hidden' if base else 'y', 'present.0.key']))

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        tokenizer_config = {'version': 'v2'}
        stub = patch.object(runtime, 'production_tokenizer', return_value=SimpleNamespace(to_dict=lambda: tokenizer_config))
        self.addCleanup(stub.stop)
        stub.start()
        self.files = {'model_base.onnx': b'base', 'model_token.onnx': b'token',
                      'config.json': json.dumps({'tokenizer': tokenizer_config}).encode()}
        for name, data in self.files.items(): (self.root / name).write_bytes(data)
        self.manifest = {'files': {name: {'sha256': hashlib.sha256(data).hexdigest()} for name, data in self.files.items()}}
        self.digest = Mock(side_effect=lambda p: hashlib.sha256(p.read_bytes()).hexdigest())
        self.rt = SimpleNamespace(SessionOptions=SimpleNamespace, disable_telemetry_events=Mock(), InferenceSession=Mock(side_effect=self.session))
        runtime._cached = None
        self.addCleanup(lambda: setattr(runtime, '_cached', None))

    def load(self, **kw): return runtime.load_runtime(self.root, self.manifest, self.digest, self.rt, **kw)

    def test_reuses_only_models_not_request_state(self):
        first, reused = self.load(); self.assertFalse(reused)
        second, reused = self.load(); self.assertTrue(reused); self.assertIs(first, second)
        self.rt.disable_telemetry_events.assert_called_once_with()
        self.assertEqual(self.rt.InferenceSession.call_count, 2)
        self.assertEqual(self.digest.call_count, 3)

    def test_bad_separate_candidate_does_not_evict_active_pair(self):
        original, _ = self.load()
        candidate = self.root / 'candidate'
        candidate.mkdir()
        for name, data in self.files.items():
            (candidate / name).write_bytes(data)
        (candidate / 'model_token.onnx').write_bytes(b'wrong')
        with self.assertRaisesRegex(ValueError, 'identity mismatch'):
            runtime.load_runtime(candidate, self.manifest, self.digest, self.rt)
        cached, reused = self.load()
        self.assertTrue(reused)
        self.assertIs(cached, original)
        self.assertEqual(self.rt.InferenceSession.call_count, 2)

    def test_verified_but_incompatible_tokenizer_preserves_active_pair(self):
        original, _ = self.load()
        candidate = self.root / 'candidate'
        candidate.mkdir()
        files = {**self.files, 'config.json': b'{"tokenizer": {}}'}
        for name, data in files.items():
            (candidate / name).write_bytes(data)
        manifest = {'files': {name: {'sha256': hashlib.sha256(data).hexdigest()}
                              for name, data in files.items()}}
        with self.assertRaisesRegex(ValueError, 'tokenizer configuration mismatch'):
            runtime.load_runtime(candidate, manifest, self.digest, self.rt)
        cached, reused = self.load()
        self.assertTrue(reused)
        self.assertIs(cached, original)
        self.assertEqual(self.rt.InferenceSession.call_count, 2)

    def test_separate_candidate_runtime_failure_preserves_active_pair(self):
        original, _ = self.load()
        candidate = self.root / 'candidate'
        candidate.mkdir()
        for name, data in self.files.items():
            (candidate / name).write_bytes(data)
        self.rt.InferenceSession.side_effect = [self.session('model_base.onnx'), RuntimeError('token graph load failed')]
        with self.assertRaisesRegex(RuntimeError, 'token graph load failed'):
            runtime.load_runtime(candidate, self.manifest, self.digest, self.rt)
        cached, reused = self.load()
        self.assertTrue(reused)
        self.assertIs(cached, original)

    def test_legacy_graph_without_incremental_cache_is_rejected(self):
        original, _ = self.load()
        candidate = self.root / 'candidate'
        candidate.mkdir()
        for name, data in self.files.items():
            (candidate / name).write_bytes(data)
        legacy = self.session('model_base.onnx')
        observed = legacy.get_inputs()
        legacy.get_inputs = lambda: [node for node in observed if node.name == 'x']
        self.rt.InferenceSession.side_effect = [legacy]
        with self.assertRaisesRegex(ValueError, 'missing decoder inputs or cache'):
            runtime.load_runtime(candidate, self.manifest, self.digest, self.rt)
        self.assertIs(self.load()[0], original)

    def test_edit_with_restored_mtime_rejected(self):
        self.load(); p = self.root / 'model_base.onnx'; before = p.stat()
        p.write_bytes(b'evil'); os.utime(p, ns=(before.st_atime_ns, before.st_mtime_ns))
        with self.assertRaisesRegex(ValueError, 'identity mismatch'): self.load()
        self.assertIsNone(runtime._cached)

    def test_same_bytes_replacement_reverified(self):
        self.load(); p = self.root / 'model_token.onnx'
        temp = self.root / 'replacement'; temp.write_bytes(b'token'); temp.replace(p)
        _, reused = self.load(); self.assertFalse(reused)
        self.assertEqual(self.digest.call_count, 6)

    def test_missing_file_does_not_reuse(self):
        self.load(); (self.root / 'config.json').unlink()
        with self.assertRaises(FileNotFoundError): self.load()
        self.assertIsNone(runtime._cached)

    def test_cancel_before_cache_hit_and_during_load(self):
        self.load()
        def cancel(): raise InterruptedError('cancelled')
        with self.assertRaises(InterruptedError): self.load(cancel=cancel)
        runtime._cached = None
        count = 0
        def later():
            nonlocal count
            count += 1
            if count == 6: raise InterruptedError('cancelled')
        with self.assertRaises(InterruptedError): self.load(cancel=later)
        self.assertIsNone(runtime._cached)

    def test_session_failure_not_cached(self):
        self.rt.InferenceSession.side_effect = RuntimeError('load failed')
        with self.assertRaises(RuntimeError): self.load()
        self.assertIsNone(runtime._cached)

    def test_file_mutation_during_session_load_rejected(self):
        def mutate(*args, **kwargs):
            (self.root / 'config.json').write_text('{"changed":true}')
            return self.session(*args, **kwargs)
        self.rt.InferenceSession.side_effect = mutate
        with self.assertRaisesRegex(ValueError, 'changed during load'): self.load()
        self.assertIsNone(runtime._cached)


if __name__ == '__main__': unittest.main()
