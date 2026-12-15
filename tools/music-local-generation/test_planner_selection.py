import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from planner_selection import PlannerSelection


class PlannerSelectionTests(unittest.TestCase):
    def test_rejection_preserves_current_and_only_qualified_switches_persist(self):
        with tempfile.TemporaryDirectory() as temporary:
            base = Path(temporary)
            manifest = base / 'profiles.json'
            state = base / 'selection.json'
            manifest.write_text(json.dumps({'initial':'qwen2.5','profiles':{
                'qwen2.5':{'weights':str(base/'old.gguf'),'port':18899},
                'qwen3':{'weights':str(base/'new.gguf'),'port':18900},
            }}))
            def make_selection():
                return PlannerSelection(manifest, state, base/'web', 8766)
            def verify(selection, name):
                if name not in selection.profiles:
                    raise ValueError('unknown-planner-profile')
                return selection.profiles[name][0]
            def rejected(port):
                self.assertEqual(port, 18900)
                self.assertEqual(selector.port(), 18899)
                raise ValueError('planner-lyric-fixture-failed')
            with patch.object(PlannerSelection, 'verify', verify):
                selector = make_selection()
                with self.assertRaisesRegex(ValueError, 'unknown'):
                    selector.switch('unknown', 'qwen2.5', rejected)
                with self.assertRaisesRegex(ValueError, 'lyric-fixture'):
                    selector.switch('qwen3', 'qwen2.5', rejected)
                with self.assertRaisesRegex(ValueError, 'previous-profile-unavailable'):
                    selector.switch(None, 'qwen2.5', rejected, restore=True)
                self.assertFalse(state.exists())
                self.assertEqual(selector.port(), 18899)
                selector.switch('qwen3', 'qwen2.5', lambda port: self.assertEqual(port,18900))
                self.assertEqual(make_selection().port(), 18900)
                with self.assertRaisesRegex(ValueError, 'stale'):
                    selector.switch('qwen3', 'qwen2.5', rejected)
                selector.switch(None, 'qwen3', rejected, restore=True)
                self.assertEqual(make_selection().port(), 18899)


if __name__ == '__main__':
    unittest.main()
