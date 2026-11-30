import json
import unittest
from unittest.mock import patch

from serve import draft_japanese_lyrics, explicit_song_settings, plan_japanese_song


class PlannerTest(unittest.TestCase):
    def test_explicit_constraints(self):
        for text, expected in [
            ('ＢＰＭ ８４、Dマイナーで。', {'bpm': 84, 'tonic': 'D', 'scale': 'natural_minor'}),
            ('BPM 140ではなく、テンポは92。キーはF♯メジャー。', {'bpm': 92, 'tonic': 'F#', 'scale': 'major'}),
            ('Dマイナーは避け、G長調。', {'tonic': 'G', 'scale': 'major'}),
            ('キーはE♭、自然短音階を使う', {'tonic': 'Eb', 'scale': 'natural_minor'}),
            ('BPM 130以上', {}),
            ('自然短音階で', {'scale': 'natural_minor'}),
            ('変ロ長調、テンポは112。', {'bpm': 112, 'tonic': 'Bb', 'scale': 'major'}),
            ('ハ長調ではなく、嬰ヘ短調。', {'tonic': 'F#', 'scale': 'natural_minor'}),
            ('イ短調とAm', {'tonic': 'A', 'scale': 'natural_minor'}),
        ]:
            with self.subTest(text=text):
                self.assertEqual(explicit_song_settings(text)[0], expected)

    def test_rejects_incompatible_constraints(self):
        for text in ('BPM 84、BPM 115', 'BPM 301', 'A長調、自然短音階', 'Dドリアン', 'ニ短調とG長調'):
            with self.subTest(text=text), self.assertRaisesRegex(ValueError, 'planner-'):
                explicit_song_settings(text)

    def test_negative_only_is_recorded(self):
        settings, excluded = explicit_song_settings('BPM 120は避け、ニ短調も使わない。')
        self.assertEqual(settings, {})
        self.assertEqual(excluded, {'bpm': [120], 'key': ['Dm']})
        self.assertEqual(explicit_song_settings('BPM 400ではなく、テンポは126。')[0], {'bpm': 126})

    @patch('serve.HTTPConnection')
    def test_retries_invalid_plan_and_preserves_user_settings(self, connection):
        bad, good = connection.return_value.getresponse.side_effect = [
            unittest.mock.Mock(status=200), unittest.mock.Mock(status=200)
        ]
        bad.read.return_value = b'{"choices":[{"message":{"content":"not JSON"}}]}'
        model = {'bpm': 120, 'key': 'G', 'mood': '切ない', 'genre': 'ballad'}
        good.read.return_value = json.dumps({
            'model': 'fixture', 'choices': [{'message': {'content': json.dumps(model)}}]
        }).encode()
        result = plan_japanese_song(8791, {'brief': 'BPM 84、ニ短調', 'lyrics': 'まだ知らない明日へ'})
        self.assertEqual(result['plan'], {**model, 'bpm': 84, 'key': 'Dm'})
        self.assertEqual(result['modelPlan'], model)
        self.assertEqual(result['scale'], 'natural_minor')
        self.assertEqual(connection.call_count, 2)

    @patch('serve.HTTPConnection')
    def test_invalid_output_never_publishes_a_fallback_plan(self, connection):
        response = connection.return_value.getresponse.return_value
        response.status = 200
        response.read.return_value = b'{"choices":[{"message":{"content":"{}"}}]}'
        with self.assertRaisesRegex(ValueError, 'planner-invalid-music-settings'):
            plan_japanese_song(8791, {'brief': '静かに', 'lyrics': ''})
        self.assertEqual(connection.call_count, 2)

    @patch('serve.HTTPConnection')
    def test_lyrics_draft_requires_one_kana_token_per_selected_note(self, connection):
        response = connection.return_value.getresponse.return_value
        response.status = 200
        for tokens in (['きゃ', 'っ', 'と'], ['きゃ', 'と'], ['~', 'きゃ', 'と'], ['きゃ', '漢', 'と']):
            with self.subTest(tokens=tokens):
                draft = {'text': 'キャット', 'tokens': tokens}
                response.read.return_value = json.dumps({
                    'model': 'local-fixture', 'choices': [{'message': {'content': json.dumps(draft)}}]
                }).encode()
                data = {'instruction': '猫の歌', 'source': '', 'slots': 3}
                if tokens == ['きゃ', 'っ', 'と']:
                    self.assertEqual(draft_japanese_lyrics(8791, data)['draft'], draft)
                else:
                    with self.assertRaisesRegex(ValueError, 'lyrics-model-output-invalid'):
                        draft_japanese_lyrics(8791, data)
                connection.return_value.close.assert_called()



if __name__ == '__main__':
    unittest.main()
