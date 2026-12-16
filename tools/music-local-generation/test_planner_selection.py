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


class PlannerQualityTests(unittest.TestCase):
    def test_all_inputs_and_saved_song_must_match(self):
        import benchmark_planner as bench
        from serve import qualify_planner_port, explicit_song_settings
        settings = [dict(match=True, brief=text, plan=dict(key=key, bpm=bpm))
                    for text, bpm, key in bench.SETTINGS]
        lyrics = [dict(match=True, requiredReadings=required, draft=dict(text=text))
                  for (_, required), text in zip(bench.LYRICS, ['こーひーときっぷをもつ', 'きっとぼーとみおくる'], strict=True)]
        for rows, drafts, error in [
                ([], lyrics, 'settings'), (settings[:-1], lyrics, 'settings'),
                (settings[::-1], lyrics, 'settings'),
                ([{**settings[0], 'plan': {'key': 'C', 'bpm': 82}}] + settings[1:], lyrics, 'settings'),
                (settings, lyrics[:1], 'lyric'), (settings, lyrics[::-1], 'lyric'),
                (settings, [lyrics[0], dict(lyrics[1], draft=dict(text='きっとぼーと'))], 'lyric')]:
            with patch.object(bench, 'measure', return_value=(rows, drafts)), self.assertRaisesRegex(ValueError, error):
                qualify_planner_port(18900)
        with patch.object(bench, 'measure', return_value=(settings, lyrics)), patch('serve.plan_japanese_song') as plan:
            plan.return_value = {'plan': {'key': 'D', 'bpm': 92}}
            with self.assertRaisesRegex(ValueError, 'settings'):
                qualify_planner_port(18900)
            plan.return_value = {'plan': {'key': 'Dm', 'bpm': 92}}
            with patch('serve.check_planner_holdout') as holdout:
                qualify_planner_port(18900)
                holdout.assert_called_once_with(18900)
            port, song = plan.call_args.args
            self.assertEqual(port, 18900)
            self.assertEqual(song['lyrics'], '海')
            self.assertEqual(explicit_song_settings(song['brief'])[0]['bpm'], 92)


if __name__ == '__main__':
    # Also exercise production HTTP handling when CI runs this file directly.
    from test_planner_gate import GateTests
    unittest.main()
