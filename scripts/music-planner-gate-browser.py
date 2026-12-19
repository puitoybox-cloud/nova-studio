"""Repeatable acceptance test with isolated Chromium, host and inference fixtures."""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / 'tools/music-local-generation'))
from test_planner_gate import GateTests, digest

test = GateTests()
observed = []
try:
    test.setUp()
    with tempfile.TemporaryDirectory() as profile:
        for mode, action, active in [
            ('pass', 'create', 'qwen2.5'), ('recorded', 'reject', 'qwen2.5'),
            ('wrong-plan', 'reject', 'qwen2.5'), ('echo', 'reject', 'qwen2.5'),
            ('pass', 'switch', 'qwen3'), ('pass', 'reopen', 'qwen3'),
            ('pass', 'restore', 'qwen2.5'), ('pass', 'reopen', 'qwen2.5'),
            ('echo', 'reject', 'qwen2.5'),
        ]:
            test.reset_host()
            test.engines['qwen3'].mode = mode
            previous = digest(test.state) if test.state.exists() else None
            raw = subprocess.check_output([
                'node', 'scripts/music-planner-gate-browser.cjs',
                f'http://127.0.0.1:{test.port}', profile, action, active
            ], cwd=root, timeout=85)
            row = json.loads(raw)
            if action == 'reject':
                test.assertEqual(previous, digest(test.state) if test.state.exists() else None)
                test.assertEqual(row['result']['error'], 'planner-settings-fixture-failed'
                                 if mode == 'wrong-plan' else 'planner-lyric-fixture-failed')
            if observed:
                test.assertEqual(row['songSha256'], observed[0]['songSha256'])
            test.assertEqual(test.selector.active(), active)
            observed.append(dict(row, mode=mode))
            print(mode, action, active, flush=True)
        if os.getenv('NOVA_GATE_REPORT'):
            Path(os.environ['NOVA_GATE_REPORT']).write_text(json.dumps(observed, indent=2))
finally:
    test.doCleanups()
