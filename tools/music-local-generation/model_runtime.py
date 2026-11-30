"""Cache a verified CPU model pair; stage replacements before publication."""
import json
import threading
from pathlib import Path

_LOCK = threading.Lock()
_cached = None


def fingerprint(paths):
    # ctime catches replacement/edit even when mtime is restored. This is a
    # local-file reuse guard; SHA-256 remains the initial identity authority.
    return tuple((str(p), s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns)
                 for p in paths for s in [p.stat()])


def production_tokenizer():
    from vendor.midi_tokenizer import MIDITokenizer

    tokenizer = MIDITokenizer('v2')
    tokenizer.set_optimise_midi(True)
    return tokenizer


def load_runtime(weights, manifest, digest, rt, cancel=None):
    global _cached
    weights = Path(weights).resolve(strict=True)
    paths = [weights / name for name in manifest['files']]
    check = cancel or (lambda: None)
    with _LOCK:
        check()
        # An invalid candidate in another directory must not evict a healthy active pair.
        active_paths = tuple(row[0] for row in _cached[0][1]) if _cached else ()
        replacing_active_files = bool(set(active_paths).intersection(map(str, paths)))
        try:
            signature = (json.dumps(manifest, sort_keys=True), fingerprint(paths))
            if _cached and _cached[0] == signature:
                return _cached[1], True
            for name, expected in manifest['files'].items():
                check()
                if digest(weights / name) != expected['sha256']:
                    raise ValueError('model identity mismatch: ' + name)
            config = json.loads((weights / 'config.json').read_text())
            if not isinstance(config, dict) or config.get('tokenizer') != production_tokenizer().to_dict():
                raise ValueError('tokenizer configuration mismatch')
            if signature[1] != fingerprint(paths):
                raise ValueError('model files changed during verification')
            # Same-path changes invalidate the old identity. A separately staged
            # candidate leaves the active pair available until all checks pass.
            if replacing_active_files:
                _cached = None
            rt.disable_telemetry_events()
            options = rt.SessionOptions()
            options.intra_op_num_threads = 2
            options.inter_op_num_threads = 1
            models = []
            for name in ['base', 'token']:
                check()
                models.append(rt.InferenceSession(str(weights / ('model_' + name + '.onnx')),
                              sess_options=options, providers=['CPUExecutionProvider']))
            check()
            if signature != (json.dumps(manifest, sort_keys=True), fingerprint(paths)):
                raise ValueError('model files changed during load')
            runtime = (tuple(models), config)
            _cached = (signature, runtime)
            return runtime, False
        except BaseException:
            if replacing_active_files:
                _cached = None
            raise
