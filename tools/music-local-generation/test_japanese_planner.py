import json
import re
import unittest
from unittest.mock import patch

from serve import draft_japanese_lyrics, explicit_song_settings, lyric_mora_pattern, plan_japanese_song


class PlannerTest(unittest.TestCase):
    def test_explicit_constraints(self):
        for text, expected in [
            ('ＢＰＭ ８４、Dマイナーで。', {'bpm': 84, 'tonic': 'D', 'scale': 'natural_minor'}),
            ('BPM 140ではなく、テンポは92。キーはF♯メジャー。', {'bpm': 92, 'tonic': 'F#', 'scale': 'major'}),
            ('Dマイナーは避け、G長調。', {'tonic': 'G', 'scale': 'major'}),
            ('キーはE♭、自然短音階を使う', {'tonic': 'Eb', 'scale': 'natural_minor'}),
            ('BPM 130以上', {}),
            ('約140 BPM、テンポは120 ~ 130', {}),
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

    def test_conjoined_exclusions_and_separate_affirmative_settings(self):
        for brief in ('BPM 120とハ長調は使わない。', 'ハ長調及びBPM 120は避ける。'):
            with self.subTest(brief=brief):
                settings, excluded = explicit_song_settings(brief)
                self.assertEqual(settings, {})
                self.assertEqual(excluded, {'bpm': [120], 'key': ['C']})
        settings, excluded = explicit_song_settings('BPM 96、ハ長調は使わない。')
        self.assertEqual(settings, {'bpm': 96})
        self.assertEqual(excluded, {'key': ['C']})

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

    def test_grammar_enforces_selected_mora_count(self):
        for slots, text, expected in [
            (1, 'きゃ', True), (1, 'きゃっ', False), (3, 'きゃっと', True),
            (3, 'きゃっとが', False), (3, 'こーひ', True), (2, 'ーこ', False),
            (2, '漢字', False), (2, 'かゃ', False), (64, 'あ' * 64, True),
            (64, 'あ' * 65, False),
        ]:
            with self.subTest(slots=slots, text=text):
                self.assertEqual(bool(re.fullmatch(lyric_mora_pattern(slots), text)), expected)

    @patch('serve.HTTPConnection')
    def test_lyrics_draft_requires_one_kana_token_per_selected_note(self, connection):
        response = connection.return_value.getresponse.return_value
        response.status = 200
        for text in ('きゃっと', 'きゃっとが', '漢字', 'ゃっと'):
            with self.subTest(text=text):
                response.read.return_value = json.dumps({
                    'model': 'local-fixture', 'choices': [{'message': {'content': json.dumps({'text': text})}}]
                }).encode()
                data = {'instruction': '猫の歌', 'source': '', 'slots': 3}
                if text == 'きゃっと':
                    self.assertEqual(draft_japanese_lyrics(8791, data)['draft'],
                                     {'text': text, 'tokens': ['きゃ', 'っ', 'と']})
                else:
                    with self.assertRaisesRegex(ValueError, 'lyrics-model-output-invalid'):
                        draft_japanese_lyrics(8791, data)
                connection.return_value.close.assert_called()

    @patch('serve.HTTPConnection')
    @patch('serve.plan_continuation_line', return_value='明日に向かう')
    def test_lyrics_continuation_retries_a_repeated_phrase(self, line, connection):
        response = connection.return_value.getresponse.return_value
        response.status = 200
        def payload(text):
            return json.dumps({'choices': [{'message': {'content': json.dumps({'text': text})}}]}).encode()
        response.read.side_effect = [payload('そらへ！'), payload('ひかりをおう')]
        result = draft_japanese_lyrics(8791, {
            'instruction': '旅立ちの歌', 'source': '', 'slots': 16,
            'context': {'section': 'サビ', 'previousLyrics': 'うみをみる そらへ', 'position': '3/5'},
        })
        self.assertEqual(result['draft']['text'], 'ひかりをおう')
        self.assertEqual(len(result['draft']['tokens']), 16)
        self.assertEqual(result['rejectedAttempts'], ['duplicate-lyric-phrase'])
        first_call = connection.return_value.request.call_args_list[0]
        body = json.loads(first_call.args[2])
        prompt = json.loads(body['messages'][1]['content'])
        self.assertEqual(prompt['直前の歌詞'], 'うみをみる そらへ')
        self.assertIn('区間の役割', prompt)
        retry = json.loads(connection.return_value.request.call_args_list[1].args[2])
        retry_pattern = retry['response_format']['json_schema']['schema']['properties']['text']['pattern']
        self.assertIsNone(re.fullmatch(retry_pattern, 'そらをみる'))
        self.assertTrue(re.fullmatch(retry_pattern, 'ひかりをおう'))

    @patch('serve.HTTPConnection')
    @patch('serve.plan_continuation_line', return_value='明日に向かう')
    def test_long_lyric_retries_incomplete_and_mechanical_endings(self, line, connection):
        response = connection.return_value.getresponse.return_value
        response.status = 200
        response.read.side_effect = [
            json.dumps({'choices': [{'message': {'content': json.dumps({'text': text})}}]}).encode()
            for text in ('ひかりみえたけれど', 'このままのままこのままのまま', 'あしたにむかう')
        ]
        result = draft_japanese_lyrics(8791, {
            'instruction': '夢に向かう歌', 'source': '', 'slots': 16,
            'context': {'section': 'サビ', 'previousLyrics': 'そらをみる', 'position': '5/5'},
        })
        self.assertEqual(result['draft']['text'], 'あしたにむかう')
        self.assertEqual(len(result['draft']['tokens']), 16)
        self.assertEqual(result['rejectedAttempts'], ['incomplete-lyric-phrase', 'mechanical-lyric-repeat'])
        bodies = [json.loads(call.args[2]) for call in connection.return_value.request.call_args_list]
        self.assertEqual([body['seed'] for body in bodies], list(range(bodies[0]['seed'], bodies[0]['seed'] + 3)))
        prompt = json.loads(bodies[0]['messages'][1]['content'])
        self.assertIn('曲全体での役割', prompt)
        self.assertEqual(prompt['この区間で歌う一行'], '明日に向かう')
        line.assert_called_once()

    @patch('serve.HTTPConnection')
    @patch('serve.plan_continuation_line', return_value='朝の風に乗る')
    def test_long_lyrics_keep_a_single_whole_line_after_repeated_echo(self, line, connection):
        response = connection.return_value.getresponse.return_value
        response.status = 200
        repeated = 'あさのかぜにのる' * 2
        response.read.return_value = json.dumps({
            'choices': [{'message': {'content': json.dumps({'text': repeated})}}]
        }).encode()
        result = draft_japanese_lyrics(8791, {
            'instruction': '夢に向かう歌', 'source': '', 'slots': 16,
            'context': {'section': 'サビ', 'previousLyrics': 'そらをみる', 'position': '5/5'},
        })
        self.assertEqual(result['draft']['text'], 'あさのかぜにのる')
        self.assertEqual(len(result['draft']['tokens']), 16)
        self.assertEqual(result['rejectedAttempts'],
                         ['mechanical-lyric-repeat', 'mechanical-lyric-repeat', 'removed-complete-line-echo'])

    @patch('serve.HTTPConnection')
    def test_required_reading_rejects_lost_long_vowels_and_sokuon(self, connection):
        response = connection.return_value.getresponse.return_value
        response.status = 200
        data = {'instruction': '喫茶店の歌', 'source': '', 'slots': 8,
                'requiredReading': 'こーひー'}
        for required, wrong, good in [('こーひー', 'こひをのむ', 'こーひーをのむ'),
                                      ('きっぷ', 'きぷをかう', 'きっぷをかう')]:
            data['requiredReading'] = required
            def payload(text):
                return json.dumps({'choices': [{'message': {'content': json.dumps({'text': text})}}]}).encode()
            response.read.side_effect = [payload(wrong), payload(wrong)]
            with self.assertRaisesRegex(ValueError, 'required-reading-missing'):
                draft_japanese_lyrics(8791, data)
            response.read.side_effect = [payload(wrong), payload(good)]
            result = draft_japanese_lyrics(8791, data)
            self.assertEqual(result['draft']['text'], good)
            self.assertEqual(result['rejectedAttempts'], ['required-reading-missing'])

    @patch('serve.plan_lyric_scene', return_value={'scene':'駅の喫茶店', 'action':'切符を持つ'})
    @patch('serve.HTTPConnection')
    def test_multiple_required_readings_must_all_be_present(self, connection, scene):
        response = connection.return_value.getresponse.return_value
        response.status = 200
        request = {'instruction': '喫茶店と旅の歌', 'source': '', 'slots': 12,
                   'requiredReadings': ['こーひー', 'きっぷ']}
        def payload(text):
            return json.dumps({'choices': [{'message': {'content': json.dumps({'text': text})}}]}).encode()
        response.read.side_effect = [payload('こーひーをのむ'), payload('こーひーときっぷをもつ')]
        result = draft_japanese_lyrics(8791, request)
        self.assertEqual(result['draft']['text'], 'こーひーときっぷをもつ')
        self.assertEqual(result['rejectedAttempts'], ['required-reading-missing'])

    @patch('serve.plan_lyric_scene', return_value={'scene':'駅の喫茶店', 'action':'切符を持つ'})
    @patch('serve.HTTPConnection')
    def test_anchored_lyrics_rejects_listing_and_checks_budget(self, connection, scene):
        response = connection.return_value.getresponse.return_value
        response.status = 200
        response.read.return_value = json.dumps({
            'choices': [{'message': {'content': json.dumps({'text': 'こーひーきっぷ'})}}]
        }).encode()
        data = {'instruction': '駅へ向かう', 'source': '', 'slots': 12,
                'requiredReadings': ['こーひー', 'きっぷ']}
        with self.assertRaisesRegex(ValueError, 'required-readings-need-connected-phrase'):
            draft_japanese_lyrics(8791, data)
        with self.assertRaisesRegex(ValueError, 'leave-no-phrase-budget'):
            draft_japanese_lyrics(8791, {**data, 'slots': 9})
        response.read.return_value = json.dumps({
            'choices': [{'message': {'content': json.dumps({'text': 'こーひーきっぷこーひー'})}}]
        }).encode()
        with self.assertRaisesRegex(ValueError, 'repeated-required-lyric-reading'):
            draft_japanese_lyrics(8791, data)



if __name__ == '__main__':
    unittest.main()
