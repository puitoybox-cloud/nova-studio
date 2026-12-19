"""Opt-in localhost Music Studio host with real offline composer and Sinsy.
No CORS, downloads, arbitrary commands, user directories or provider calls.
"""
import argparse
import base64
import json
import secrets
import ssl
import time
import ipaddress
import re
import unicodedata
from http.client import HTTPConnection
import io
from http.cookies import SimpleCookie
import tempfile
import threading
import wave
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from compose import compose, digest
from cancellation import ComposerJobs
from synthesis_process import run_synthesis
from semantic_search import MaterialRanker
from planner_selection import PlannerSelection
from packaged_planner import MODEL_NAME, PackagedPlanner

from package_paths import web_root
ROOT = web_root(Path(__file__).resolve().parent)
LOCK = threading.Lock()


PLANNER_TONICS = ('C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B')
JAPANESE_TONICS = dict(zip('ハニホヘトイロ', 'CDEFGAB'))
JAPANESE_KEY_PATTERN = re.compile(r'(嬰|変)?([ハニホヘトイロ])\s*(長調|短調)')
TONIC_PATTERN = r'([A-G](?:#|b)?)'
MODE_PATTERN = r'(ナチュラルマイナー|自然短音階|マイナー|メジャー|短調|長調|min(?:or)?|maj(?:or)?|m)'
NEGATED_SETTING = re.compile(r'^\s*(?:は|を|も|には|に)?\s*(?:避け|外し|使わ|しない|しません|ではなく|でなく|じゃなく|以外|不可|禁止|ではない|でない|じゃない)')


def explicit_song_settings(brief):
    """Extract only supported, affirmative music settings from instructions."""
    text = unicodedata.normalize('NFKC', brief).replace('♭', 'b').replace('♯', '#')
    found, excluded = {}, {}

    def record(field, value, match):
        if not affirmative(match):
            excluded.setdefault(field, []).append(value)
            return
        keep(field, value)

    def keep(field, value):
        if field in found and found[field] != value:
            raise ValueError('planner-conflicting-' + field)
        found[field] = value

    tempo = r'(?<![A-Za-z0-9_.])BPM\s*(?:は|を|[:=])?\s*(\d+)(?![\d.])|(?<![\d.])(\d+)\s*BPM\b|テンポ(?:は|を|[:=])\s*(\d+)(?![\d.])'
    key_prefix = r'(?:(?:key|キー|調)\s*(?:は|を|[:=])?\s*)'
    key_match = re.compile(
        key_prefix + TONIC_PATTERN + r'\s*' + MODE_PATTERN + r'?(?![a-z#])|(?<![a-z])' +
        TONIC_PATTERN + r'\s*' + MODE_PATTERN + r'(?![a-z#])', re.I)

    tempo_matches = list(re.finditer(tempo, text, re.I))
    latin_keys = list(key_match.finditer(text))
    japanese_keys = list(JAPANESE_KEY_PATTERN.finditer(text))
    ordered = sorted(tempo_matches + latin_keys + japanese_keys, key=lambda match: match.start(), reverse=True)
    conjunction = re.compile(r'\s*(?:と|および|及び|ならびに)\s*')
    excluded_matches = set()
    following = None
    for match in ordered:
        linked_exclusion = (following is not None and following.span() in excluded_matches
                            and conjunction.fullmatch(text[match.end():following.start()]))
        if NEGATED_SETTING.match(text[match.end():]) or linked_exclusion:
            excluded_matches.add(match.span())
        following = match

    def affirmative(match):
        return match.span() not in excluded_matches and not NEGATED_SETTING.match(text[match.end():])

    for match in tempo_matches:
        approximate = (re.match(r'^\s*(?:以上|以下|未満|前後|くらい|ぐらい|程度|ほど|台|から|[~〜～]|[-–]\s*\d)', text[match.end():])
                       or re.search(r'(?:約|およそ|だいたい)\s*$', text[:match.start()]))
        if not approximate:
            bpm = int(next(n for n in match.groups() if n is not None))
            if not 30 <= bpm <= 300 and affirmative(match):
                raise ValueError('planner-explicit-bpm-outside-range')
            record('bpm', bpm, match)

    def record_key(tonic, mode, match):
        if tonic not in PLANNER_TONICS:
            if affirmative(match):
                raise ValueError('planner-explicit-key-unsupported')
            return
        scale = 'natural_minor' if mode and (mode.lower() in ('m', 'min', 'minor')
                 or mode in ('ナチュラルマイナー', '自然短音階', 'マイナー', '短調')) else 'major'
        if not affirmative(match):
            excluded.setdefault('key', []).append(tonic + ('m' if scale == 'natural_minor' else ''))
            return
        keep('tonic', tonic)
        if mode:
            keep('scale', scale)

    for match in latin_keys:
        tonic, mode = match.group(1, 2) if match[1] else match.group(3, 4)
        record_key(tonic[0].upper() + tonic[1:].lower(), mode, match)
    for match in japanese_keys:
        accidental, note, mode = match.groups()
        suffix = {'嬰': '#', '変': 'b', None: ''}[accidental]
        record_key(JAPANESE_TONICS[note] + suffix, mode, match)

    scales = {'メジャースケール': 'major', '長音階': 'major', '自然短音階': 'natural_minor',
              'ナチュラルマイナー': 'natural_minor', 'natural minor': 'natural_minor'}
    for match in re.finditer('|'.join(scales), text, re.I):
        record('scale', scales[match[0].lower()], match)
    unsupported = r'ハーモニックマイナー|和声短音階|メロディックマイナー|旋律短音階|ドリアン|ミクソリディアン|ペンタトニック|harmonic minor|melodic minor|dorian|mixolydian|pentatonic'
    if any(affirmative(match) for match in re.finditer(unsupported, text, re.I)):
        raise ValueError('planner-explicit-scale-unsupported')
    if 'tonic' in found and 'scale' not in found:
        found['scale'] = 'major'
    genres = {'バラード': 'ballad', 'ポップ': 'pop', 'ballad': 'ballad', 'pop': 'pop'}
    for match in re.finditer(r'バラード|ポップ|\bballad\b|\bpop\b', text, re.I):
        record('genre', genres[match[0].lower()], match)
    for match in re.finditer(r'曲調(?:は|を|[:=])\s*(優しい|切ない|明るい)', text):
        record('mood', match[1], match)
    return found, excluded


def validated_model_plan(reply, fields):
    message = reply['choices'][0]['message']['content']
    plan = json.loads(message)
    if (not isinstance(plan, dict) or set(plan) != set(fields)
            or type(plan['bpm']) is not int or not 30 <= plan['bpm'] <= 240
            or any(plan[k] not in fields[k]['enum'] for k in ('key', 'mood', 'genre'))):
        raise ValueError('planner-invalid-music-settings')
    return plan


def planner_connection(endpoint):
    port, token = endpoint if isinstance(endpoint, tuple) else (endpoint, None)
    headers = {'Content-Type': 'application/json'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    return HTTPConnection('127.0.0.1', port, timeout=45), headers


def plan_japanese_song(port, data):
    brief, lyrics = data.get('brief'), data.get('lyrics')
    if not isinstance(brief, str) or not isinstance(lyrics, str) or not (brief.strip() or lyrics.strip()):
        raise ValueError('planner-text-required')
    if len(brief) > 1000 or len(lyrics) > 4000:
        raise ValueError('planner-text-limit')
    settings, excluded = explicit_song_settings(brief)
    fields = {
        'bpm': {'type': 'integer', 'minimum': 30, 'maximum': 240},
        'key': {'type': 'string', 'enum': [n + suffix for n in PLANNER_TONICS for suffix in ('','m')]},
        'mood': {'type': 'string', 'enum': ['優しい', '切ない', '明るい']},
        'genre': {'type': 'string', 'enum': ['ballad', 'pop']},
    }
    if 'bpm' in excluded and 'bpm' not in settings:
        fields['bpm']['enum'] = [bpm for bpm in range(30, 241) if bpm not in excluded['bpm']]
    if 'key' in excluded or 'scale' in excluded:
        fields['key']['enum'] = [
            key for key in fields['key']['enum'] if key not in excluded.get('key', ())
            and ('natural_minor' if key.endswith('m') else 'major') not in excluded.get('scale', ())
        ]
    if not fields['bpm'].get('enum', True) or not fields['key']['enum']:
        raise ValueError('planner-excluded-setting')
    schema = {'type': 'object', 'properties': fields, 'required': list(fields), 'additionalProperties': False}
    body = {
        'messages': [
            {'role': 'system', 'content': 'あなたは日本語の作曲プランナーです。指示と歌詞の意味を読み取り、BPM、調、曲調、ジャンルをJSONで提案してください。明示されたBPMと調を優先してください。'},
            {'role': 'user', 'content': json.dumps({'作曲指示': brief, '参考歌詞': lyrics}, ensure_ascii=False)},
        ],
        'response_format': {'type': 'json_schema', 'json_schema': {'name': 'song_plan', 'schema': schema}},
        'temperature': 0, 'max_tokens': 160, 'stream': False,
    }
    for attempt in range(2):
        connection, headers = planner_connection(port)
        try:
            connection.request('POST', '/v1/chat/completions', json.dumps(body),
                               headers)
            response = connection.getresponse()
            raw = response.read(65537)
            if response.status != 200 or len(raw) > 65536:
                raise ValueError('planner-invalid-response')
            try:
                reply = json.loads(raw)
                model_plan = validated_model_plan(reply, fields)
            except (KeyError, IndexError, TypeError, ValueError):
                if attempt:
                    raise ValueError('planner-invalid-music-settings') from None
                body['messages'].append({'role': 'user', 'content': '4項目をスキーマ通りに再生成してください。'})
                continue
            plan = dict(model_plan)
            tonic = settings.get('tonic', plan['key'].removesuffix('m'))
            scale = settings.get('scale', 'natural_minor' if plan['key'].endswith('m') else 'major')
            plan['key'] = tonic + ('m' if scale == 'natural_minor' else '')
            for field in ('bpm', 'mood', 'genre'):
                if field in settings:
                    plan[field] = settings[field]
            if any(({**plan, 'scale': scale}).get(field) in choices for field, choices in excluded.items()):
                if attempt:
                    raise ValueError('planner-excluded-setting')
                body['messages'].append({'role': 'user', 'content': '次の使用禁止設定を避けて再生成してください。'
                                         + json.dumps(excluded, ensure_ascii=False)})
                continue
            return {'plan': plan, 'scale': scale, 'explicitSettings': settings,
                    'modelPlan': model_plan, 'model': str(reply.get('model', 'local'))[:120], 'provider': 'loopback'}
        finally:
            connection.close()


# Keep these rules shared by constrained decoding and the independent validator.
SMALL_LYRIC_KANA = 'ぁぃぅぇぉゃゅょゎ'
COMBINING_LYRIC_KANA = 'きぎしじちぢにひびぴみりふうてでとどゔくぐすずつ'


def lyric_mora_atoms(excluded_openings=()):
    full = ''.join(chr(code) for code in range(ord('ぁ'), ord('ゖ') + 1)
                   if chr(code) not in SMALL_LYRIC_KANA)
    opening = ''.join(char for char in full if char not in excluded_openings)
    opening_compound = ''.join(char for char in COMBINING_LYRIC_KANA if char not in excluded_openings)
    small = f'[{SMALL_LYRIC_KANA}]'
    return f'([{opening_compound}]{small}|[{opening}])', f'([{COMBINING_LYRIC_KANA}]{small}|[{full}ー])'


def lyric_mora_pattern(slots, excluded_openings=()):
    first, subsequent = lyric_mora_atoms(excluded_openings)
    return f'^{first}{subsequent}{{0,{slots - 1}}}$' if slots > 1 else f'^{first}$'


def anchored_lyric_pattern(required, slots):
    """Place fixed readings in order, reserving a sung ending after them."""
    morae = sum(len(re.findall(r'[ぁ-ゖー][ぁぃぅぇぉゃゅょゎ]?', term)) for term in required)
    bridges = len(required) - 1
    ending = slots - morae - bridges
    if ending < 2:
        raise ValueError('required-lyric-readings-leave-no-phrase-budget')
    _, subsequent = lyric_mora_atoms()
    anchors = '[とがをにへでやのもは]?'.join(re.escape(term) for term in required)
    return f'^{anchors}{subsequent}{{2,{ending}}}$'


def plan_lyric_scene(port, instruction, source, required, slots):
    """Choose a concrete scene and action before fitting the reading to notes."""
    fields = {'scene': {'type':'string'}, 'action': {'type':'string'}}
    body = {
        'messages': [
            {'role':'system', 'content':'日本語の作詞の構想を作る。歌詞そのものではなく、誰が何を見たりする場面かをsceneに書く。次に、歌い手か登場人物が何をするかを、短い終止形の動詞を使ってactionに書く。指定の読みを場面の意味に結び付ける。指定がAメロなら状況、Bメロなら変化、サビなら中心感情を優先する。'},
            {'role':'user', 'content':json.dumps({'作詞指示':instruction,'参考歌詞':source,'必須の読み':required,'音符数':slots}, ensure_ascii=False)},
        ],
        'response_format':{'type':'json_schema','json_schema':{'name':'lyric_scene','schema':{
            'type':'object','properties':fields,'required':list(fields),'additionalProperties':False}}},
        'temperature':0, 'max_tokens':128, 'stream':False,
    }
    connection, headers = planner_connection(port)
    try:
        connection.request('POST', '/v1/chat/completions', json.dumps(body), headers)
        response = connection.getresponse()
        raw = response.read(65537)
        if response.status != 200 or len(raw) > 65536:
            raise ValueError('lyric-scene-response')
        scene = json.loads(json.loads(raw)['choices'][0]['message']['content'])
        if not isinstance(scene, dict) or set(scene) != fields.keys() or any(
                not isinstance(value, str) or not 1 <= len(value.strip()) <= 160 for value in scene.values()):
            raise ValueError('lyric-scene-invalid')
        return scene
    except (KeyError, IndexError, TypeError) as error:
        raise ValueError('lyric-scene-invalid') from error
    finally:
        connection.close()


def plan_continuation_line(port, instruction, source, context, slots):
    """Let the planner write a natural line before fitting its pronunciation."""
    schema = {'type': 'object', 'additionalProperties': False, 'required': ['line'],
              'properties': {'line': {'type': 'string', 'pattern': r'^[一-龯々ぁ-ゖァ-ヺー]{2,40}$'}}}
    body = {
        'messages': [
            {'role': 'system', 'content': 'あなたは日本語の作詞家です。指定されたテーマと前の行を踏まえて、次に歌う短い一行をlineに書いてください。主題に沿って情景や気持ちを一つだけ表現します。普通の漢字かな交じり表記で、文を言い切ってください。曲の説明や別の話題は書きません。'},
            {'role': 'user', 'content': json.dumps({
                'テーマ': instruction, '参考歌詞': source, '今の区間': context['section'],
                '曲中の位置': context['position'], '直前までの歌詞': context['previousLyrics'],
                '読みのおよその長さ': slots,
            }, ensure_ascii=False)},
        ],
        'response_format': {'type': 'json_schema', 'json_schema': {'name': 'lyric_line', 'schema': schema}},
        'temperature': 0, 'max_tokens': 80, 'stream': False,
    }
    connection, headers = planner_connection(port)
    try:
        connection.request('POST', '/v1/chat/completions', json.dumps(body), headers)
        response = connection.getresponse()
        raw = response.read(65537)
        if response.status != 200 or len(raw) > 65536:
            raise ValueError('lyric-line-response')
        result = json.loads(json.loads(raw)['choices'][0]['message']['content'])
        line = unicodedata.normalize('NFKC', result['line'])
        if not re.fullmatch(schema['properties']['line']['pattern'], line):
            raise ValueError('lyric-line-invalid')
        return line
    except (KeyError, IndexError, TypeError) as error:
        raise ValueError('lyric-line-invalid') from error
    finally:
        connection.close()


def draft_japanese_lyrics(port, data):
    instruction, source, slots = (data.get(key) for key in ('instruction', 'source', 'slots'))
    if (not isinstance(instruction, str) or not 1 <= len(instruction.strip()) <= 1000
            or not isinstance(source, str) or len(source) > 2000
            or type(slots) is not int or not 1 <= slots <= 64):
        raise ValueError('invalid-lyrics-draft-input')
    legacy = data.get('requiredReading', '')
    required = data.get('requiredReadings', [legacy] if legacy != '' else [])
    if (not isinstance(required, list) or len(required) > 8
            or any(not isinstance(term, str) or len(term) > 64
                   or not re.fullmatch(lyric_mora_pattern(slots), term) for term in required)
            or 'requiredReadings' in data and 'requiredReading' in data):
        raise ValueError('invalid-required-lyric-reading')
    anchored = anchored_lyric_pattern(required, slots) if len(required) > 1 else None
    prompt = {'指示': instruction, '選択範囲の参考歌詞': source, '音符数': slots}
    context = data.get('context')
    failures = []
    if context is not None:
        caps = {'section': 64, 'previousLyrics': 240, 'position': 24}
        if (not isinstance(context, dict) or context.keys() != caps.keys()
                or any(not isinstance(context[key], str) or len(context[key]) > size
                       for key, size in caps.items())):
            raise ValueError('invalid-lyrics-continuation-context')
        prompt['区間'] = context['section'] + ' ' + context['position']
        prompt['直前の歌詞'] = context['previousLyrics']
        if re.fullmatch(r'[1-9]\d*/[1-9]\d*', context['position']):
            current, total = map(int, context['position'].split('/'))
            if current == total:
                prompt['曲全体での役割'] = 'これまでの場面を受けて、気持ちか行動の着地点を描く。'
            elif current == 1:
                prompt['曲全体での役割'] = '歌い手が見た景色や起こした行動から始める。'
        prompt['つながり'] = '同じ登場人物と場面を引き継ぐ。直前の歌詞を繰り返さず、この区間の新しい一節を作る。自然な言葉で、できるだけ音符数に近い長さにする。'
        if 'サビ' in context['section']:
            prompt['区間の役割'] = '指示の中心となる気持ちを、短い歌詞で歌う。'
        elif 'Bメロ' in context['section']:
            prompt['区間の役割'] = '気持ちや行動が動き出す直前の情景を描く。'
        if not required:
            try:
                prompt['この区間で歌う一行'] = plan_continuation_line(port, instruction, source, context, slots)
            except ValueError as error:
                failures.append(str(error) if str(error).startswith('lyric-line-') else 'lyric-line-invalid')
    if required:
        prompt['必ずそのまま含める読み'] = required
    if anchored:
        prompt['場面の構想'] = plan_lyric_scene(port, instruction, source, required, slots)
        prompt['構造'] = '指定の読みを順番に一度ずつ使い、必要な箇所に助詞を入れる。歌い手か登場人物が何をするか、一つの短い終止形の動詞で言い切る。語を並べたり、助詞や動詞の途中で止めたりしない。'
    schema = {'type': 'object', 'additionalProperties': False, 'required': ['text'],
              'properties': {'text': {'type': 'string', 'pattern': anchored or lyric_mora_pattern(slots)}}}
    body = {
        'messages': [
            {'role': 'system', 'content': '日本語の歌詞を選択範囲だけ下書きしてください。参考歌詞があれば指示に沿って修正します。歌うときの表記を、ひらがなと長音だけでtextに返してください。例：ゆきがふる。拗音は「きゃ」のように続けて書きます。モーラ数は音符数以下にし、説明や漢字は書かないでください。'},
            {'role': 'user', 'content': json.dumps(prompt, ensure_ascii=False)},
        ],
        'response_format': {'type': 'json_schema', 'json_schema': {'name': 'lyrics_draft', 'schema': schema}},
        'temperature': 0, 'max_tokens': 32 + slots * 4, 'stream': False,
    }
    if context:
        body['messages'][0]['content'] = (
            '日本語の歌詞を一節だけ作る。指示された場面を前に進め、誰かの動きや気持ちを自然な日本語で歌う。'
            '直前の歌詞は物語の手がかりであり、新しい歌詞に書き写さない。言葉を引き伸ばすための水増しはしない。'
            '一節の中で情景か動作が伝わるようにして、助詞や活用の途中で切らずに歌い切る。'
            '歌うときの読みをひらがなと長音だけでtextに返す。助詞の「は」「へ」「を」は発音どおりに書く。'
            '「この区間で歌う一行」があれば、その行の意味と動作を保って読みを作る。長すぎるときは修飾語を省き、述語は最後まで残す。'
            '歌い手や場面を説明なく変えない。最後の区間は直前の場面から自然につながる短い述語で結ぶ。'
            '説明は書かず、音符数より多いモーラは使わない。'
        )
    recent_lines = {
        re.sub(r'[、。!?]', '', unicodedata.normalize('NFKC', line))
        for line in context['previousLyrics'].split()
    } if context else set()
    recent_openings = {line[0] for line in recent_lines if line}
    if context:
        body.update(temperature=.38, seed=sum(ord(char) for char in context['position'] + instruction))
    def copied_line(spelling):
        return spelling in recent_lines or any(
            (len(line) >= 4 and line in spelling or len(spelling) >= 6 and spelling in line)
            and not any(line in term for term in required) for line in recent_lines
        )

    attempts = 3 if context else 2
    for attempt in range(attempts):
        connection, headers = planner_connection(port)
        try:
            connection.request('POST', '/v1/chat/completions', json.dumps(body), headers)
            response = connection.getresponse()
            raw = response.read(65537)
            if response.status != 200 or len(raw) > 65536:
                raise ValueError('lyrics-model-response')
            try:
                reply = json.loads(raw)
                draft = json.loads(reply['choices'][0]['message']['content'])
                if not isinstance(draft, dict) or set(draft) != {'text'} or not isinstance(draft['text'], str):
                    raise ValueError('schema')
                text = unicodedata.normalize('NFKC', draft['text'].strip())
                spelling = re.sub(r'[、。!?\s]', '', text)
                if not spelling or len(text) > 2000:
                    raise ValueError('empty-or-oversize')
                if not re.fullmatch(r'[ぁ-ゖー]+', spelling):
                    raise ValueError('non-kana')
                tokens = re.findall(r'[ぁ-ゖー][ぁぃぅぇぉゃゅょゎ]?', spelling)
                if (spelling[0] == 'ー' or any(token[0] in SMALL_LYRIC_KANA for token in tokens)
                        or any(len(token) > 1 and token[0] not in COMBINING_LYRIC_KANA
                               for token in tokens)):
                    raise ValueError('invalid-kana-reading')
                if len(tokens) > slots:
                    raise ValueError('mora-overflow')
                if copied_line(spelling):
                    raise ValueError('duplicate-lyric-phrase')
                if context and len(tokens) >= 4:
                    if spelling.endswith(('っ', 'を', 'ーー', 'だから', 'けれど', 'けれども', 'のに')):
                        raise ValueError('incomplete-lyric-phrase')
                    run = re.search(r'([ぁ-ゖー]{1,5})\1{2}', spelling)
                    echoed = re.fullmatch(r'([ぁ-ゖー]{4,12})\1', spelling)
                    if run or echoed:
                        if attempt + 1 != attempts or required or not echoed or run:
                            raise ValueError('mechanical-lyric-repeat')
                        # Retain one whole generated line when the decoder has
                        # appended the complete line a second time.
                        spelling = echoed[1]
                        if copied_line(spelling) or spelling.endswith(('っ', 'を', 'ー', 'だから', 'けれど', 'けれども', 'のに')):
                            raise ValueError('mechanical-lyric-repeat')
                        text = spelling
                        tokens = re.findall(r'[ぁ-ゖー][ぁぃぅぇぉゃゅょゎ]?', spelling)
                        failures.append('removed-complete-line-echo')
                if any(term not in spelling for term in required):
                    raise ValueError('required-reading-missing')
                if anchored and not re.fullmatch(anchored, spelling):
                    raise ValueError('required-readings-need-connected-phrase')
                if anchored:
                    if any(spelling.count(term) > sum(anchor.count(term) for anchor in required) for term in set(required)):
                        raise ValueError('repeated-required-lyric-reading')
                    if spelling.endswith(('ーー', 'っ', 'を', 'へ')):
                        raise ValueError('incomplete-lyric-phrase')
                tokens.extend(['~'] * (slots - len(tokens)))
                return {'draft': {'text': text, 'tokens': tokens}, 'rejectedAttempts': failures,
                        'model': str(reply.get('model', 'local'))[:120], 'provider': 'loopback'}
            except (KeyError, IndexError, TypeError, ValueError) as error:
                reason = str(error) if type(error) is ValueError else 'schema'
                failures.append(reason)
                if attempt + 1 == attempts:
                    raise ValueError('lyrics-model-output-invalid: ' + ', '.join(failures)) from None
                if context:
                    body['seed'] += 1
                if reason in ('duplicate-lyric-phrase', 'mechanical-lyric-repeat', 'incomplete-lyric-phrase'):
                    ignored = {'この区間で歌う一行'}
                    if reason == 'duplicate-lyric-phrase':
                        ignored.add('直前の歌詞')
                    retry_prompt = {key: value for key, value in prompt.items() if key not in ignored}
                    body['messages'][1]['content'] = json.dumps(retry_prompt, ensure_ascii=False)
                    if reason == 'duplicate-lyric-phrase' and not required:
                        schema['properties']['text']['pattern'] = lyric_mora_pattern(slots, recent_openings)
                guidance = {
                    'duplicate-lyric-phrase': '直前と同じ一節を出さず、指示に沿う別の動きや情景を書いてください。',
                    'required-reading-missing': f'指定された読み（{"、".join(required)}）をすべて一字も変えずにtextへ入れてください。',
                    'required-readings-need-connected-phrase': '指定順の読みを使い、構想に合う短い述語で結んでください。',
                    'mechanical-lyric-repeat': '同じ音や言葉を三回続けず、場面に合う別の言葉で歌ってください。',
                    'incomplete-lyric-phrase': '最後を助詞や語の途中にせず、場面の動作を短い終止形で言い切ってください。',
                    'repeated-required-lyric-reading': '必須の読みは指定された回数だけにして、最後に場面の動作を入れてください。',
                    'non-kana': '漢字とカタカナは使わず、すべてひらがなに直してください。',
                    'invalid-kana-reading': '小書きかなと長音の位置を見直してください。',
                    'mora-overflow': '助詞や修飾語を減らして、短いひと続きの歌詞にしてください。',
                }.get(reason, '空でない歌詞をtextに入れ、指定のJSON形式で返してください。')
                body['messages'].append({'role': 'user', 'content': guidance + f'{slots}モーラ以下で返してください。'})
        finally:
            connection.close()


def sinsy_preroll_seconds(tree):
    """Sinsy 0.92 adds one measure before a first note that is not a rest."""
    tempo, numerator, denominator = 100., 4, 4
    for event in tree.findall('./part/measure/*'):
        if event.tag == 'note':
            if event.find('rest') is not None:
                return 0.
            if not (20 <= tempo <= 400 and 1 <= numerator <= 32 and denominator in (1, 2, 4, 8, 16, 32)):
                raise ValueError('invalid Sinsy preroll tempo or meter')
            return 60 * numerator * 4 / (tempo * denominator)
        if event.tag == 'attributes':
            numerator = int(event.findtext('time/beats', str(numerator)))
            denominator = int(event.findtext('time/beat-type', str(denominator)))
        sounds = [event] if event.tag == 'sound' else event.findall('sound')
        for sound in sounds:
            if 'tempo' in sound.attrib:
                tempo = float(sound.attrib['tempo'])
    return 0.


def synthesize(xml, executable, dictionary, voice, directory, cancel=None):
    if cancel: cancel()
    if not isinstance(xml, str) or len(xml.encode()) > 1048576 or '<!DOCTYPE' in xml.upper() or '<!ENTITY' in xml.upper():
        raise ValueError('bounded MusicXML without external entities required')
    voice_lock = json.loads((Path(__file__).parent / 'source-lock.json').read_text())['voiceFile']['sha256']
    if digest(voice) != voice_lock: raise ValueError('voice identity mismatch')
    import xml.etree.ElementTree as ET
    tree = ET.fromstring(xml)
    if tree.tag != 'score-partwise' or len(tree.findall('part')) != 1 or len(tree.findall('.//note')) > 4096:
        raise ValueError('single-part bounded score required')
    divisions = 1; beats = 0.
    for measure in tree.findall('./part/measure'):
        d = measure.findtext('./attributes/divisions')
        if d is not None: divisions = int(d)
        if divisions < 1: raise ValueError('invalid score divisions')
        for note in measure.findall('note'):
            duration = int(note.findtext('duration', '0'))
            if duration < 0: raise ValueError('invalid score duration')
            beats += duration / divisions
    if not 0 < beats <= 256: raise ValueError('score exceeds bounded synthesis length')
    preroll = sinsy_preroll_seconds(tree)
    source, target = Path(directory) / 'score.musicxml', Path(directory) / 'vocal.wav'
    source.write_text(xml, encoding='utf-8')
    run_synthesis([str(executable), '-m', str(voice), '-x', str(dictionary), '-o', str(target), str(source)], cancel=cancel)
    if cancel: cancel()
    if target.stat().st_size > 64 * 1048576: raise ValueError('WAV exceeds import bound')
    with wave.open(str(target), 'rb') as audio:
        first_frame = round(preroll * audio.getframerate())
        frames = audio.getnframes() - first_frame
        if frames <= 0 or frames / audio.getframerate() > 120 or audio.getsampwidth() != 2:
            raise ValueError('generated WAV outside import bounds')
        if first_frame:
            audio.setpos(first_frame)
            result = io.BytesIO()
            with wave.open(result, 'wb') as aligned:
                aligned.setnchannels(audio.getnchannels())
                aligned.setsampwidth(audio.getsampwidth())
                aligned.setframerate(audio.getframerate())
                aligned.writeframes(audio.readframes(frames))
            return result.getvalue()
    return target.read_bytes()


def check_planner_holdout(port):
    # Separate from benchmark_planner. Explicit settings are normally repaired
    # by the host, so inspect the model's original answer as well.
    bpm = 94 + secrets.randbelow(47)
    key = secrets.choice(('Dm', 'G', 'Am', 'F'))
    request = {'brief': f'BPM {bpm}、キーは{key}、曲調は明るい、ポップ', 'lyrics': '朝の光が窓を照らす'}
    expected = {'bpm': bpm, 'key': key, 'genre': 'pop', 'mood': '明るい'}
    try:
        song = plan_japanese_song(port, request)
        if song.get('modelPlan') != expected or song.get('plan') != expected:
            raise ValueError('wrong-settings')
    except (ValueError, OSError, KeyError) as error:
        raise ValueError('planner-settings-fixture-failed') from error

    # Distinguish a requested short edit from echoing the reference or
    # concatenating required words. Count the held notes separately.
    subject, verb = secrets.choice((('ほし', 'ひかる'), ('かぜ', 'ふく'), ('ゆき', 'ふる')))
    line = subject + 'が' + verb
    try:
        response = draft_japanese_lyrics(port, {
            'instruction': f'「つき」を「{subject}」に、動詞を「{verb}」に変更し、助詞「が」を残す。ほかの言葉は加えない。',
            'source': 'つきがのぼる', 'slots': 7})
        draft = response['draft']
        if draft.get('text') != line or draft.get('tokens') != list(line) + ['~'] * (7 - len(line)):
            raise ValueError('wrong-edit')
    except (ValueError, OSError, KeyError) as error:
        raise ValueError('planner-lyric-fixture-failed') from error


def qualify_planner_port(port):
    # Use the same pinned fixture inputs as the production benchmark.
    from benchmark_planner import SETTINGS, LYRICS, measure
    settings, lyrics = measure(port)
    if len(settings) != len(SETTINGS) or not SETTINGS or not all(
            row.get('match') is True and row.get('brief') == brief
            and row.get('plan', {}).get('bpm') == bpm and row.get('plan', {}).get('key') == key
            for row, (brief, bpm, key) in zip(settings, SETTINGS)):
        raise ValueError('planner-settings-fixture-failed')
    connected = (r'こーひーときっぷを(?:もつ|にぎる|みつめる)',
                 r'きっとぼーと(?:みおくる|みつめる|はなれる)')
    if len(lyrics) != len(connected) or len(lyrics) != len(LYRICS) or not all(
            row.get('match') is True and row.get('requiredReadings') == required
            and re.fullmatch(pattern, row.get('draft', {}).get('text', ''))
            for row, pattern, (_, required) in zip(lyrics, connected, LYRICS)):
        raise ValueError('planner-lyric-fixture-failed')
    # Replay the saved-song browser fixture through the candidate before activation.
    # Never send a user's song or lyrics as benchmark input.
    replay = plan_japanese_song(port, {'brief': 'ニ短調、BPM 92を維持', 'lyrics': '海'})['plan']
    if replay.get('bpm') != 92 or replay.get('key') != 'Dm':
        raise ValueError('planner-settings-fixture-failed')
    check_planner_holdout(port)


def bundled_web_revision():
    try:
        manifest = json.loads((ROOT / 'asset-manifest.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None
    if not isinstance(manifest, dict) or manifest.get('format') != 'NOVA_BUNDLED_WEB_ASSETS':
        return None
    revision = manifest.get('buildRevision')
    return revision if isinstance(revision, str) and re.fullmatch(r'[0-9a-f]{40}', revision) else None


def handler(options, port, token):
    origin = getattr(options, 'origin', None) or f'http://127.0.0.1:{port}'
    remote = origin.startswith('https://')
    authority = origin.split('://', 1)[1]
    sessions = {}
    semantic_directory = getattr(options, 'semantic_model', None)
    semantic_ranker = MaterialRanker(semantic_directory, family=getattr(options, 'semantic_model_family', 'ruri')) if semantic_directory else None
    selection = getattr(options, 'planner_selection', None)
    packaged_planner = getattr(options, 'packaged_planner', None)
    composer_jobs = ComposerJobs()
    singer_jobs = ComposerJobs(kind="sing", timeout=125)
    pairing = getattr(options, 'pairing', None)
    attempts = {}
    auth_lock = threading.Lock()
    revision = bundled_web_revision()
    host_metadata = 'window.__NOVA_GENERATION_HOST__=true;'
    if revision:
        host_metadata += 'window.__NOVA_BUILD_REVISION__=' + json.dumps(revision) + ';'
    host_metadata = f'<script>{host_metadata}</script></head>'.encode('utf-8')

    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs): super().__init__(*args, directory=str(ROOT), **kwargs)
        def setup(self):
            super().setup(); self.connection.settimeout(15)
        def allowed(self): return self.headers.get('Host') == authority
        def authenticated(self):
            if not remote: return True
            cookie = SimpleCookie()
            try: cookie.load(self.headers.get('Cookie', ''))
            except Exception: return False
            value = cookie.get('__Host-nova')
            with auth_lock: return bool(value and sessions.get(value.value, 0) > time.monotonic())
        def log_message(self, *args): pass  # Never log pairing codes or session credentials.
        def pairing_page(self, status=401, message='Macに表示中の接続コードを入力してください。再起動・別のブラウザで再接続した後は、再入力が必要です。'):
            raw = ('<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
                   '<title>Music Studio / Pair（接続）</title><style>body{font:16px system-ui;max-width:32rem;margin:24px auto;padding:0 12px}h1{font-size:22px;margin:8px 0}p{margin:8px 0}input,button{font:inherit;padding:8px;box-sizing:border-box}input{width:100%}button{margin-top:8px}</style>'
                   '<h1>Mac engine（生成エンジン接続）</h1><p role="status">' + message + '</p>'
                   '<form method="post" action="/__nova_generation/pair"><label>Pairing code（接続コード）'
                   '<input name="code" type="password" autocomplete="off" required maxlength="128"></label><button>Connect（接続）</button></form>'
                   '<p>Macを起動したまま使用してください。再接続後は同じURLから曲を開けます。</p>'
                   '<p>端末・URLごとに保存領域が異なります。曲の移動にはFull Backup（完全バックアップ）を使用してください。</p></html>').encode()
            self.send_response(status); self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(raw))); self.end_headers(); self.wfile.write(raw)

        def pair(self):
            if self.headers.get('Origin') != origin: return self.send_error(403)
            peer = self.client_address[0]; now = time.monotonic()
            with auth_lock:
                previous, count = attempts.get(peer, (now, 0))
                if now - previous > 60: previous, count = now, 0
                attempts[peer] = (previous, count + 1)
            if count >= 5: return self.pairing_page(429, 'Too many attempts（試行回数の上限です）。1分後にMacのコードを確認して再接続してください。')
            try:
                size = int(self.headers.get('Content-Length', '0'))
                if not 0 < size <= 256: return self.send_error(413)
                from urllib.parse import parse_qs
                code = parse_qs(self.rfile.read(size).decode()).get('code', [''])[0]
                if not secrets.compare_digest(code, pairing): return self.pairing_page(403, 'Code mismatch（接続コードが一致しません）。Macに現在表示されているコードを確認してください。')
            except (ValueError, UnicodeError): return self.send_error(400)
            session = secrets.token_urlsafe(32)
            with auth_lock:
                sessions.clear()  # One paired browser; re-pair revokes the previous session.
                sessions[session] = now + 8 * 3600
            self.send_response(303)
            self.send_header('Set-Cookie', f'__Host-nova={session}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=28800')
            self.send_header('Location', '/music-studio.html'); self.end_headers()

        def end_headers(self):
            self.send_header('Cache-Control', 'no-store'); self.send_header('X-Content-Type-Options', 'nosniff')
            super().end_headers()
        def reply(self, status, data):
            raw = json.dumps(data).encode(); self.send_response(status); self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(raw))); self.end_headers(); self.wfile.write(raw)
        def do_GET(self):
            if not self.allowed(): return self.send_error(403)
            if not self.authenticated(): return self.pairing_page()
            if self.path == '/__nova_generation/status':
                planner_state = selection.state if selection and not remote else {}
                return self.reply(200, {
                    'token': token, 'semanticSearch': bool(semantic_ranker and not remote),
                    'composer': bool(options.weights), 'planner': bool(selection or packaged_planner or getattr(options, 'planner_port', None)),
                    'plannerProfile': planner_state.get('active') or (MODEL_NAME if packaged_planner else None),
                    'plannerProfiles': list(selection.profiles) if planner_state else [],
                    'previousPlannerProfile': planner_state.get('previous'),
                    'singer': bool(options.sinsy and options.dictionary and options.voice),
                    'localOnly': not remote, 'executionDevice': 'host',
                    'transport': 'https-paired' if remote else 'loopback',
                })
            # Never expose hidden files or runtime/model directories through static serving.
            from urllib.parse import unquote
            relative = unquote(self.path.split('?', 1)[0])
            resolved = Path(self.translate_path(self.path)).resolve()
            if not resolved.is_relative_to(ROOT): return self.send_error(403)
            if relative.strip('/').split('/')[0] in {'tools', 'tests', 'verification', 'native', 'scripts'}: return self.send_error(403)
            if any(part.startswith('.') for part in relative.split('/') if part): return self.send_error(403)
            if resolved.is_file() and resolved.suffix == '.html':
                raw = resolved.read_bytes().replace(b'</head>', host_metadata)
                self.send_response(200); self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.send_header('Content-Length', str(len(raw))); self.end_headers(); self.wfile.write(raw); return
            return super().do_GET()
        def list_directory(self, path): return self.send_error(403)
        def do_HEAD(self): return self.send_error(405)
        def do_POST(self):
            if self.allowed() and remote and self.path == '/__nova_generation/pair': return self.pair()
            if not self.authenticated() or not self.allowed() or self.headers.get('Origin') != origin or not secrets.compare_digest(self.headers.get('X-Nova-Generation', ''), token):
                return self.send_error(403)
            if self.path not in ['/__nova_generation/compose', '/__nova_generation/plan', '/__nova_generation/lyrics', '/__nova_generation/planner-switch', '/__nova_generation/material-search', '/__nova_generation/sing', '/__nova_generation/cancel-compose', '/__nova_generation/cancel-sing']: return self.send_error(404)
            try:
                size = int(self.headers.get('Content-Length', '0'))
                if not 0 < size <= 1100000: return self.send_error(413)
                data = json.loads(self.rfile.read(size))
                if not isinstance(data, dict): raise ValueError('generation-object-required')
                if self.path == '/__nova_generation/planner-switch':
                    if remote or not selection:
                        return self.reply(403, {'error': 'planner-switch-unavailable'})
                    restore = set(data) == {'restore','expected'} and data['restore'] is True
                    if not restore and set(data) != {'target', 'expected'}:
                        raise ValueError('invalid-planner-selection-request')
                    if not LOCK.acquire(blocking=False):
                        return self.reply(409, {'error': 'generation-busy'})
                    try:
                        return self.reply(200, selection.switch(data.get('target'), data['expected'],
                                                               qualify_planner_port, restore=restore))
                    finally:
                        LOCK.release()
                if self.path == '/__nova_generation/material-search':
                    if not semantic_ranker or remote:
                        return self.reply(503, {'error': 'local-semantic-model-unavailable'})
                    if not LOCK.acquire(blocking=False):
                        return self.reply(409, {'error': 'generation-busy'})
                    try:
                        return self.reply(200, {'scores': semantic_ranker.rank(
                            data.get('query'), data.get('descriptions'))})
                    finally:
                        LOCK.release()
                if self.path in ('/__nova_generation/plan', '/__nova_generation/lyrics'):
                    if not LOCK.acquire(blocking=False): return self.reply(409, {'error': 'generation-busy'})
                    try:
                        planner = selection.port() if selection else getattr(options, 'planner_port', None)
                        if len(json.dumps(data)) > 36000:
                            raise ValueError('planner-text-limit')
                        if packaged_planner:
                            planner = packaged_planner.connect()
                        if not planner:
                            raise ValueError('local-planner-unavailable')
                        operation = draft_japanese_lyrics if self.path.endswith('/lyrics') else plan_japanese_song
                        started = time.monotonic()
                        result = operation(planner, data)
                        result['elapsedMs'] = round((time.monotonic() - started) * 1000)
                        return self.reply(200, result)
                    finally:
                        LOCK.release()
                singing = self.path.endswith(('/sing', '/cancel-sing'))
                jobs = singer_jobs if singing else composer_jobs
                if self.path.endswith(('/cancel-compose', '/cancel-sing')):
                    jobs.cancel(data.get('requestId'))
                    return self.reply(200, {'cancellationRequested': True, 'method': 'terminate-owned-process-group' if singing else 'cooperative-between-model-steps'})
                request_id = data.get('requestId')
                if not LOCK.acquire(blocking=False): return self.reply(409, {'error': 'generation-busy'})
                began = False
                try:
                    cancel = jobs.begin(request_id) if request_id is not None else None
                    began = request_id is not None
                    with tempfile.TemporaryDirectory(prefix='nova-generation-') as directory:
                        if self.path.endswith('/compose'):
                            if not options.weights: raise ValueError('local model weights not configured')
                            for key in ['seed', 'events', 'bpm', 'max_ticks']:
                                if type(data.get(key)) is not int: raise ValueError('integer settings required')
                            result = compose(options.weights, Path(directory) / 'abc', cancel=cancel, **{k: data[k] for k in ['seed', 'events', 'bpm', 'max_ticks']}, **{k: data[k] for k in ['key', 'pitch_min', 'pitch_max', 'numerator', 'denominator', 'style', 'description', 'genre', 'chords', 'sourceNotes'] if k in data})
                        else:
                            if not all([options.sinsy, options.dictionary, options.voice]): raise ValueError('local Sinsy assets not configured')
                            audio = synthesize(data.get('scoreXML'), options.sinsy, options.dictionary, options.voice, directory, cancel=cancel)
                            result = {'engine': 'Sinsy 0.92 HMM', 'voice': 'NIT SONG070 F001 0.90', 'license': 'CC-BY-3.0', 'wavBase64': base64.b64encode(audio).decode()}
                    if cancel: cancel()
                    return self.reply(200, result)
                finally:
                    try:
                        if began: jobs.finish(request_id)
                    finally: LOCK.release()
            except Exception as error: return self.reply(422, {'error': str(error)[:400]})
    return Handler


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--port', type=int, default=8766); p.add_argument('--weights', type=Path)
    p.add_argument('--sinsy', type=Path); p.add_argument('--dictionary', type=Path); p.add_argument('--voice', type=Path)
    p.add_argument('--semantic-model', type=Path, help='Local Ruri ONNX model and tokenizer directory')
    p.add_argument('--semantic-model-family', choices=['ruri', 'e5', 'minilm'], default='ruri')
    p.add_argument('--packaged-planner', type=Path)
    p.add_argument('--planner-manifest', type=Path)
    p.add_argument('--planner-state', type=Path)
    p.add_argument('--planner-port', type=int, help='Local chat-completions model server bound to 127.0.0.1')
    p.add_argument('--lan-ip', help='Explicit private IPv4 address; HTTPS certificate required')
    p.add_argument('--tls-cert', type=Path); p.add_argument('--tls-key', type=Path)
    options = p.parse_args()
    if options.planner_port is not None and (not 1024 <= options.planner_port <= 65535 or options.planner_port == options.port): p.error('planner port outside bounds or conflicts with host port')
    if options.planner_manifest or options.planner_state:
        if options.planner_port or options.lan_ip or not (options.planner_manifest and options.planner_state):
            p.error('planner profiles require manifest and state, and a loopback Music Studio host')
        options.planner_selection = PlannerSelection(options.planner_manifest, options.planner_state, ROOT, options.port)
    if options.packaged_planner:
        if any((options.planner_port, options.planner_manifest, options.lan_ip)):
            p.error('Packaged planner requires exclusive loopback configuration')
        options.packaged_planner = PackagedPlanner(options.packaged_planner.resolve(strict=True))
    bind = '127.0.0.1'
    if options.lan_ip:
        address = ipaddress.ip_address(options.lan_ip)
        if address.version != 4 or not any(address in ipaddress.ip_network(network) for network in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')) or address.is_loopback or address.is_unspecified or address.is_link_local: p.error('private LAN IPv4 required')
        if not options.tls_cert or not options.tls_key: p.error('LAN requires certificate and key trusted by iPad')
        bind = str(address); options.origin = f'https://{bind}:{options.port}'
        options.pairing = secrets.token_urlsafe(24)
    elif options.tls_cert or options.tls_key: p.error('TLS options require --lan-ip')
    if not 1024 <= options.port <= 65535: p.error('port outside bounds')
    class Server(ThreadingHTTPServer):
        allow_reuse_address = True
        tls_context = None
        def get_request(self):
            connection, peer = super().get_request()
            connection.settimeout(10)
            if self.tls_context:
                try: connection = self.tls_context.wrap_socket(connection, server_side=True)
                except Exception:
                    connection.close(); raise
            return connection, peer
    server = Server((bind, options.port), handler(options, options.port, secrets.token_urlsafe(32)))
    server.daemon_threads = True
    if options.lan_ip:
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); context.minimum_version = ssl.TLSVersion.TLSv1_2
        context.load_cert_chain(options.tls_cert, options.tls_key)
        server.tls_context = context
        print('Pairing code (expires when host exits): ' + options.pairing, flush=True)
    print(f'{getattr(options, "origin", None) or f"http://127.0.0.1:{options.port}"}/music-studio.html', flush=True)
    companion = None
    if options.packaged_planner and not options.lan_ip and options.port == 8765:
        import audio_companion
        companion = audio_companion.start(Path(__file__).resolve().parent, Path.home())
    try: server.serve_forever()
    except KeyboardInterrupt: pass
    finally:
        server.server_close()
        if companion is not None:
            audio_companion.stop(companion)
        if options.packaged_planner:
            options.packaged_planner.close()
