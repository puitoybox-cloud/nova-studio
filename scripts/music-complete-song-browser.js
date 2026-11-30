// Run against the production loopback host with the licensed Sinsy assets configured.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {chromium} = require('playwright');

const base = new URL(process.env.NOVA_SONG_ORIGIN || 'http://127.0.0.1:8878');
assert.equal(base.hostname, '127.0.0.1');
const isInstrumental = process.env.NOVA_SONG_INSTRUMENTAL === '1';
const title = isInstrumental ? '光の向こうへ（器楽曲）' : '光の向こうへ';
const bars = 40, bpm = 128;
const verses = [
  [
    "風が止んだ交差点",
    "か ぜ が や ん だ こ う さ て ん ~"
  ],
  [
    "握りしめた地図をひらく",
    "に ぎ り し め た ち ず お ひ ら く ~"
  ],
  [
    "消えかけた星が呼んでる",
    "き え か け た ほ し が よ ん で る ~"
  ],
  [
    "靴の底で夜を蹴った",
    "く つ の そ こ で よ る お け っ た ~"
  ],
  [
    "傷だらけのこの両手で",
    "き ず だ ら け の こ の りょ う て で ~"
  ],
  [
    "こぼれそうな夢を集め",
    "こ ぼ れ そ う な ゆ め お あ つ め ~ ~"
  ],
  [
    "君の声が届くほうへ",
    "き み の こ え が と ど く ほ う え ~"
  ],
  [
    "怖いままで走り出すよ",
    "こ わ い ま ま で は し り だ す よ ~ ~"
  ],
  [
    "光の向こうへ駆けて",
    "ひ か り の む こ う え か け て ~ ~"
  ],
  [
    "涙も連れてゆくから",
    "な み だ も つ れ て ゆ く か ら ~ ~"
  ],
  [
    "ふたりで描いた空を",
    "ふ た り で え が い た そ ら お ~ ~"
  ],
  [
    "この手で明日へつなぐよ",
    "こ の て で あ し た え つ な ぐ よ ~ ~"
  ],
  [
    "光の向こうへ駆けて",
    "ひ か り の む こ う え か け て ~ ~"
  ],
  [
    "もう一度君に会うまで",
    "も う い ち ど き み に あ う ま で ~"
  ],
  [
    "何度でも風を追い越す",
    "な ん ど で も か ぜ お お い こ す ~"
  ],
  [
    "いま僕らの朝が始まる",
    "い ま ぼ く ら の あ さ が は じ ま る ~"
  ],
  [
    "ほどけた夜の片隅に",
    "ほ ど け た よ る の か た す み に ~"
  ],
  [
    "君の名前を残した",
    "き み の な ま え お の こ し た ~ ~"
  ]
];
const readings = verses.map(([,reading]) => reading);
const lyricNotes = readings.join(' ').split(' ').length;
const harmonyVerses = verses.slice(8,16);
const sections = ['Intro', 'Verse', 'Pre-chorus', 'Chorus', 'Final chorus', 'Outro'];
const launchOptions = {
  headless: true, viewport: {width: 1440, height: 1000},
  args: ['--autoplay-policy=no-user-gesture-required'],
  ...(process.env.CHROME_EXECUTABLE ? {executablePath: process.env.CHROME_EXECUTABLE} : {})
};

async function run() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'nova-song-'));
  let context, page;
  const steps = [];
  async function guideStep(projectId, label, route) {
    const assistantUrl = '#music-studio/ai-editor/' + projectId;
    if (!page.url().endsWith(assistantUrl)) {
      assert.equal(await page.evaluate(id => MusicStudio.productionOpenAction('assistant', id), projectId), true);
      await page.waitForURL('**' + assistantUrl);
    }
    const panel = page.locator('.music-ai-panel');
    await panel.getByRole('button', {name:'Assistant',exact:true}).click();
    const before = await page.evaluate(async id => JSON.stringify(await MusicStudio.indexedDbRepository().get(id)), projectId);
    await panel.locator('#musicAIInstruction').fill(isInstrumental ? '器楽曲で完成WAVまでの手順' : '曲を完成させる手順');
    await panel.getByRole('button', {name: 'Preview（確認）', exact: true}).click();
    const guide = panel.locator('.music-ai-production-guide[open]');
    await guide.locator('[data-ai-guide-project]').waitFor();
    if (isInstrumental) assert.equal(await guide.getByRole('button', {name: /歌詞を割り付け|Sinsyで歌唱/}).count(), 0);
    await guide.getByRole('button', {name: label, exact: true}).click();
    if (route) await page.waitForURL('**#music-studio/' + route + '/' + projectId);
    assert.equal(await page.evaluate(async id => JSON.stringify(await MusicStudio.indexedDbRepository().get(id)), projectId), before, 'Guide must not write production data');
    steps.push(label);
    console.error('Guide opened: ' + label);
  }
  const external = [], pageErrors = [];
  async function open(hash = '') {
    context = await chromium.launchPersistentContext(profile, launchOptions);
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === base.origin || ['blob:', 'data:'].includes(url.protocol)) return route.continue();
      external.push(url.href);
      return route.abort();
    });
    const page = context.pages()[0];
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('console', message => {
      if(message.text().startsWith('Song production:')) console.error(message.text());
    });
    await page.goto(new URL('/music-studio.html' + hash, base).href);
    await page.waitForFunction(() => MusicStudio.state.loaded);
    return page;
  }
  try {
    page = await open('#music-studio/new-project');
    await page.locator('#msProjectName').fill('制作工程テストの作業場');
    await page.getByRole('button', {name: '作成して保存', exact: true}).click();
    await page.waitForFunction(() => MusicStudio.state.projects.some(p => p.projectName === '制作工程テストの作業場'));
    const seed = await page.evaluate(() =>
      MusicStudio.state.projects.find(p => p.projectName === '制作工程テストの作業場').projectId);
    await page.goto(new URL('/music-studio.html#music-studio/ai-editor/'+seed,base).href);
    await guideStep(seed, '曲を作る');
    const panel = page.locator('.music-ai-panel');
    await panel.locator('#aiSongTitle').fill(title);
    await panel.locator('#aiSongBpm').fill(String(bpm));
    await panel.locator('#aiSongKey').fill('D');
    await panel.locator('#aiSongBars').fill(String(bars));
    await panel.locator('#aiSongTracks').fill('melody, drums, bass, piano, strings, harmony');
    await panel.getByRole('button', {name: 'Preview（確認）', exact: true}).click();
    const request = panel.getByRole('button', {name: 'Confirmして新規作成'});
    const approval = panel.getByRole('group', {name: '実行前の承認'});
    await request.click();
    await approval.getByRole('button', {name: '拒否', exact: true}).click();
    assert.equal(await page.evaluate(async () => (await MusicStudio.indexedDbRepository().list()).length), 1);
    await panel.getByRole('button', {name: 'Preview（確認）', exact: true}).click();
    await request.click();
    await approval.getByRole('button', {name: '取消', exact: true}).click();
    assert.equal(await page.evaluate(async () => (await MusicStudio.indexedDbRepository().list()).length), 1);
    await request.click();
    await approval.getByRole('button', {name: '承認して実行'}).click();
    await page.waitForFunction(name => MusicStudio.state.projects.some(p => p.projectName === name &&
      MusicStudio.state.midiEditor?.projectId === p.projectId), title);

    const id = await page.evaluate(title => MusicStudio.state.projects.find(p => p.projectName === title).projectId, title);
    await guideStep(id, 'メロディーを作る', 'midi-editor');
    await guideStep(id, 'コードと編曲を考える');
    await panel.locator('#aiCandidateKind').selectOption('arrangement');
    await panel.getByRole('button', {name: 'A/B/Cを生成', exact: true}).click();
    await panel.locator('.music-ai-candidates article').first().waitFor();
    await page.evaluate(async ({title, readings}) => {
      const app = MusicStudio, editor = MusicStudioEditor, session = app.state.midiEditor;
      const p = app.state.projects.find(p => p.projectName === title);
      const score = {melody:[],piano:[],bass:[],drums:[],strings:[],harmony:[]};
      const add = (track, pitch, tick, duration, velocity) =>
        score[track].push({pitch, startTick:tick, durationTicks:duration, velocity});
      const chords = {
        D:[38,57,62,66], A:[45,57,61,64], Bm:[47,54,59,62],
        G:[43,55,59,62], Em:[40,55,59,64], Fsm:[42,54,57,61],
        Gm:[43,55,58,62], Asus:[45,57,62,64]
      };
      const progression = [
        'D','A','Bm','G',
        'Bm','G','D','A','Bm','G','Em','A',
        'Gadd9','A/G','F#m7','Bm','Em7','Gadd9','Asus','A',
        'Dadd9','A/C#','Bm','Gadd9','D','A/C#','G','A',
        'Dadd9','A/C#','Bm','G','Em7','F#m7','Gadd9','A',
        'Bm','G','Gm','D'
      ];
      // Each pair is [beat within the bar, MIDI pitch]. Motif returns in the second chorus.
      const phrases = [
        [4,[[0,66],[.5,66],[1,64],[1.5,62],[2.5,66],[3,69]],[[0,67],[.5,66],[1,62],[2,59],[2.5,62],[3,64]]],
        [6,[[.5,66],[1,69],[1.5,66],[2,64],[2.5,62],[3,66]],[[0,64],[.5,61],[1,64],[1.5,66],[2,69],[2.5,64],[3,61]]],
        [8,[[0,66],[.5,69],[1,66],[1.5,62],[2.5,66],[3,69]],[[0,67],[.5,66],[1,62],[1.5,64],[2,67],[2.5,69],[3,71]]],
        [10,[[.5,71],[1,67],[1.5,64],[2,67],[2.5,69],[3,71]],[[0,73],[.5,71],[1,69],[1.5,66],[2,64],[2.5,66],[3,69]]],
        [12,[[0,67],[.75,69],[1.25,71],[2,74],[2.75,71],[3.25,69]],[[0,69],[.5,71],[1,73],[1.5,76],[2,73],[2.5,71],[3,69]]],
        [14,[[0,69],[.5,73],[1,76],[1.5,73],[2,69],[2.5,71],[3,73]],[[0,74],[.5,73],[1,71],[1.5,69],[2,66],[2.5,69],[3,71]]],
        [16,[[0,71],[.5,67],[1,64],[1.5,67],[2.5,71],[3,74]],[[0,74],[.5,71],[1,67],[1.5,69],[2,71],[2.5,74],[3,76]]],
        [18,[[0,76],[.5,74],[1,71],[1.5,74],[2,76],[2.5,74],[3,71]],[[0,73],[.5,71],[1,69],[1.5,71],[2,73],[2.5,76],[3.25,76]]],
        [20,[[0,78],[1.25,76],[1.75,74],[2.25,73],[2.75,74],[3.25,76]],[[0,76],[.5,73],[1,69],[1.5,71],[2,73],[2.5,74],[3,76]]],
        [22,[[0,78],[1,76],[1.5,74],[2,71],[2.5,74],[3,76]],[[0,74],[.5,71],[1,67],[1.5,69],[2,71],[2.5,74],[3,76]]],
        [24,[[0,78],[1,76],[1.5,74],[2,73],[2.5,74],[3,76]],[[0,81],[.5,78],[1,76],[1.5,73],[2,76],[2.5,78],[3,76]]],
        [26,[[0,74],[.5,71],[1,67],[1.5,69],[2,71],[2.5,74],[3,76]],[[0,76],[.5,74],[1,73],[1.5,71],[2,73],[2.5,76],[3,78]]],
        [28,[[0,78],[1.25,76],[1.75,74],[2.25,73],[2.75,74],[3.25,76]],[[0,76],[.5,73],[1,69],[1.5,71],[2,73],[2.5,74],[3,76]]],
        [30,[[0,78],[1,76],[1.5,74],[2,71],[2.5,74],[3,76]],[[0,74],[.5,71],[1,69],[1.5,71],[2,74],[2.5,76],[3,78]]],
        [32,[[0,79],[1,78],[1.5,76],[2,74],[2.5,76],[3,78]],[[0,81],[.5,78],[1,76],[1.5,73],[2,76],[2.5,78],[3,81]]],
        [34,[[0,81],[.5,79],[1,78],[1.5,74],[2,76],[2.5,78],[3,79]],[[0,76],[.5,74],[1,73],[1.5,71],[2,69],[2.5,71],[3,73]]],
        [36,[[0,74],[1,71],[1.5,69],[2,66],[2.5,69],[3,71]],[[0,74],[.5,71],[1,67],[1.5,69],[2,71],[2.5,74],[3,74]]],
        [38,[[0,74],[1,70],[1.5,67],[2,69],[2.5,70],[3,74]],[[0,74],[.5,73],[1,69],[1.5,66],[2,64],[2.5,66],[3,62]]]
      ];
      // Keep the existing melody and build a descending bass into both chorus entries.
      const bassOverrides={'A/G':43,'A/C#':37};
      let previousKeys=[54,57,62,66];
      for(const name of progression){
        if(chords[name])continue;
        const parsed=MusicStudioAIComposition.ensembleChords(name)[0];
        const root=bassOverrides[name]??(36+parsed.root);
        previousKeys=MusicStudioAIComposition.performanceVoicing(parsed.pcs,51,73,previousKeys);
        chords[name]=[root,...previousKeys];
      }
      const scale=[1,2,4,6,7,9,11];
      let previousHarmony;
      phrases.forEach(([bar,...measures],i)=>{
        if(measures.flat().length!==readings[i].split(' ').length)throw Error('lyric fixture length at phrase '+(i+1));
        measures.forEach((notes, offset)=>notes.forEach(([beat,pitch],j)=>{
          const tick=(bar+offset)*1920+beat*480;
          const duration=Math.round(((notes[j+1]?.[0]??4)-beat)*480)-(j===notes.length-1?72:28);
          if(bar===32&&offset===1&&j===3)pitch+=2;
          add('melody',pitch,tick,duration,(bar>=20?88:76)+(beat%1===0?6:0));
          if(bar>=20&&bar<36){
            const thirdBelow=scale.includes((pitch-3)%12)?pitch-3:pitch-4;
            const chordTones=chords[progression[bar+offset]].slice(1).map(note=>note%12);
            const choices=[thirdBelow,pitch-5,pitch-7].filter(note=>scale.includes(note%12));
            const harmony=choices.reduce((best,note)=>{
              const cost=n=>Math.abs(n-thirdBelow)*2+Math.abs(n-(previousHarmony??thirdBelow))
                +(beat%1===0&&!chordTones.includes(n%12)?8:0);
              return cost(note)<cost(best)?note:best;
            },thirdBelow);
            previousHarmony=harmony;
            add('harmony',harmony,tick+24,Math.max(1,duration-42),beat%1===0?69:60);
          }
        }));
      });
      for(const [bar,name] of progression.entries()){
        const [root,...voicing]=chords[name],tick=bar*1920,chorus=bar>=20&&bar<36,verse=bar>=4&&bar<12;
        if(bar<2){
          const hook=phrases[8][bar+1].slice(0,4);
          for(const [beat,pitch] of hook)add('piano',pitch,tick+beat*480,195,67);
          add('piano',voicing[0],tick,1440,49);
        }else if(chorus){
          for(const offset of [0,720,1440])for(const [voice,pitch] of voicing.entries()){
            const delay=voice*(bar>=28?9:17);
            add('piano',pitch+12,tick+offset+delay,(offset===1440?420:580)-delay,offset===0?(bar>=28?76:69):61);
          }
        }else{
          const arpeggio=bar>=4&&bar<8?[0,2,1,2,0,1,2,1]:bar>=12&&bar<20?[0,1,2,0,1,2,1,2]:[0,1,2,1,0,2,1,2];
          for(let step=0;step<(bar===39?4:8);step++)
            add('piano',voicing[arpeggio[step]]+12,tick+step*240,300,step%2?47:59);
        }
        if(bar>=12&&bar<38) for(const [voice,pitch] of voicing.entries()){
          const onset=48+voice*14;
          add('strings',pitch,tick+onset,1790-voice*14,chorus?56+Math.floor((bar-20)/4)*2:38+Math.min(12,bar-12)*2);
          if(bar>=28&&bar<36&&voice===voicing.length-1&&bar%2===1)
            add('strings',pitch+12,tick+1200,600,53);
        }
        for(const offset of chorus?[0,720,960,1440,1680]:bar<4||bar>=38?[0]:[0,960,1440])
          add('bass',offset===1680?root+12:root,tick+offset,chorus?210:offset===0?820:400,chorus?84:68);
        if(bar>=4&&bar<38){
          if([12,20,28,32].includes(bar))add('drums',49,tick,390,92);
          for(let step=0;step<8;step++)add('drums',step===7&&chorus?46:42,tick+step*240,120,(step%2?42:61)+(chorus?10:0));
          for(const offset of chorus?[0,720,960,1680]:[0,960])add('drums',36,tick+offset,150,chorus?94:75);
          for(const offset of [480,1440])add('drums',verse?37:38,tick+offset,155,chorus?91:66);
          if([11,19,27,35].includes(bar))for(const [i,pitch] of [45,47,50].entries())
            add('drums',pitch,tick+1560+i*120,104,66+i*7);
        }
      }
      for(const [track,notes] of Object.entries(score))editor.addNotesToTrack(session,track,notes);
      const r = await app.saveMidiEditor();
      if (!r.ok) throw Error(r.error || r.message);
      return p.projectId;
    }, {title,readings});
    async function assignLyrics(trackId, lines){
      const form = page.locator('#musicLyricsForm');
      const reading = lines.map(([,value]) => value).join(' ');
      await form.locator('[name=trackId]').selectOption(trackId);
      await form.locator('[name=fromNote]').fill('1');
      await form.locator('[name=toNote]').fill(String(reading.split(' ').length));
      await form.locator('[name=text]').fill(lines.map(([text]) => text).join(' '));
      await form.locator('[name=reading]').fill(reading);
      await page.getByRole('button', {name: 'Preview（割付を確認）'}).click();
      await page.getByRole('button', {name: 'Apply / Save（採用・保存）'}).click();
      await page.waitForFunction(({id,trackId}) => MusicStudio.state.projects.find(p => p.projectId === id)
        .syllableAssignments.some(record => record.trackId === trackId), {id,trackId});
    }
    if (!isInstrumental) {
      await guideStep(id, '日本語歌詞を割り付ける', 'lyrics-notes');
      await assignLyrics('melody',verses);
      await assignLyrics('harmony',harmonyVerses);
    }

    await guideStep(id, 'メロディーを作る', 'midi-editor');
    const playbackTracks = await page.evaluate(async () => {
      const playback = await MusicStudio.editorPlayMelody();
      if (!playback.ok || !playback.scheduledNotes.length) throw Error('MIDI playback unavailable');
      const ids = [...new Set(playback.scheduledNotes.filter(note=>note.audible).map(note=>note.trackId))];
      MusicStudio.editorStopMelody();
      return ids.sort();
    });
    assert.deepEqual(playbackTracks,['bass','drums','harmony','melody','piano','strings']);
    console.error('MIDI and lyric playback verified. Rendering vocals and final audio.');
    if (!isInstrumental) await guideStep(id, 'Sinsyで歌唱を生成する', 'lyrics-notes');
    const voice = isInstrumental ? null : await page.evaluate(async ({id,bars,bpm}) => {
      const app = MusicStudio, project = () => app.state.projects.find(p => p.projectId === id);
      const ok = r => {if (!r?.ok) throw Error(r?.error || r?.message || JSON.stringify(r));return r};
      const stats = async blob => {
        let frames=0,rate=0,peak=0;
        for await(const pcm of app.pcmDecodeWavStream(blob)){
          rate=pcm.sampleRate;
          frames+=pcm.channels[0].length;
          for(const channel of pcm.channels)for(const sample of channel)peak=Math.max(peak,Math.abs(sample));
        }
        if (peak <= .001) throw Error('silent audio');
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),
          n => n.toString(16).padStart(2,'0')).join('');
        return {hash,peak,bytes:blob.size,frames,rate};
      };
      const record = project().syllableAssignments.find(row=>row.trackId==='melody');
      const {assetId} = ok(await app.generateLocalScoreVocal(id,record.id));
      const take = project().longWavAssets.find(a => a.id === assetId);
      console.log('Song production: lead vocal generated');
      const source=await app.pcmLoadLongWav(id,assetId);
      const introFrames = Math.round(take.sampleRate * 4 * 4 * 60 / bpm);
      let vocalFrame=0,verseAudible=false;
      for await(const chunk of app.pcmDecodeWavStream(source)){
        for(const sample of chunk.channels[0]){
          if(vocalFrame<introFrames-take.sampleRate&&Math.abs(sample)>.01)throw Error('vocal covers the intro');
          if(vocalFrame>=introFrames&&vocalFrame<introFrames+take.sampleRate&&Math.abs(sample)>.01)verseAudible=true;
          vocalFrame++;
        }
        if(vocalFrame>=introFrames+take.sampleRate)break;
      }
      if(!verseAudible)throw Error('vocal missed the first verse');
      const end = Math.min(take.frames,Math.round(take.sampleRate * bars * 4 * 60 / bpm));
      ok(await app.vocalEdit(id,assetId,{...take.vocalTake.edits[0],gainDb:-3,end}));
      const vocal = await stats((await app.vocalRender(id,assetId)).blob);
      const harmonyRecord = project().syllableAssignments.find(row=>row.trackId==='harmony');
      const harmony = ok(await app.generateLocalScoreVocal(id,harmonyRecord.id,{startMeasure:21,endMeasure:36}));
      console.log('Song production: harmony vocal generated');
      const effects = [{kind:'score-harmony',id:harmony.assetId,...await stats((await app.vocalRender(id,harmony.assetId)).blob)}];
      return {assetId, harmonyId:harmony.assetId, vocal, effects};
    }, {id,bars,bpm});
    if (!isInstrumental) await guideStep(id, '歌唱を録音・編集する', 'vocal');
    await guideStep(id, '音量と音のバランスを整える', 'mixing-workspace');
    const stems = await page.evaluate(async ({id,isInstrumental}) => {
      const tracks = isInstrumental ? ['melody','drums','bass','piano','strings'] : ['drums','bass','piano','strings'];
      const result = await MusicStudio.midiRenderStems(id,tracks);
      if (!result.ok) throw Error(result.error || result.message);
      return result.completed;
    }, {id,isInstrumental});
    await guideStep(id, '曲全体を仕上げる', 'mixing-master');
    const report = await page.evaluate(async ({id,bars,bpm,voice,stems}) => {
      const app = MusicStudio, project = () => app.state.projects.find(p => p.projectId === id);
      const ok = r => {if (!r?.ok) throw Error(r?.error || r?.message || JSON.stringify(r));return r};
      const stats = async blob => {
        let frames=0,rate=0,peak=0;
        for await(const pcm of app.pcmDecodeWavStream(blob)){
          rate=pcm.sampleRate;
          frames+=pcm.channels[0].length;
          for(const channel of pcm.channels)for(const sample of channel)peak=Math.max(peak,Math.abs(sample));
        }
        if (peak <= .001) throw Error('silent audio');
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),
          n => n.toString(16).padStart(2,'0')).join('');
        return {hash,peak,bytes:blob.size,frames,rate};
      };
      const instruments = [];
      console.log('Song production: four instrument stems rendered');
      for (const stem of stems) instruments.push({...stem,...await stats(await app.pcmLoadLongWav(id,stem.assetId))});
      const route = (id,role,gainDb,balance=0) => ({key:'wav:'+id,role,gainDb,balance,startSeconds:0,muted:false});
      const settings = {melody:[0,0],drums:[-7.5,0],bass:[-6,0],piano:[-9,-.27],strings:[-13,.32]};
      const plan = {format:'nova-final-export-plan-v1',includeMidi:true,targetLufs:-15,ceilingDb:-1,routes:[
        ...(voice ? [route(voice.harmonyId,'vocal',-15,.28),route(voice.assetId,'vocal',0)] : []),
        ...stems.map(s => route(s.assetId,'instrument',...settings[s.trackId]))
      ]};
      const candidate = ok(await app.finalPreview(id,plan)).candidate;
      console.log('Song production: Mix, Master and stems packaged');
      const file = name => candidate.files.find(f => f.name === name).blob;
      const master = await stats(file('Master.wav')), mix = await stats(file('Mix.wav'));
      const instrumental = await stats(file('Instrumental.wav'));
      const vocalStem = voice ? await stats(file('Vocal-Stem.wav')) : null;
      if(voice){
      const readers=['Mix.wav','Vocal-Stem.wav','Instrumental.wav'].map(name=>app.pcmDecodeWavStream(file(name)));
      for(;;){
        const [mixChunk,voiceChunk,instrumentChunk]=await Promise.all(readers.map(reader=>reader.next()));
        if(mixChunk.done&&voiceChunk.done&&instrumentChunk.done)break;
        if(mixChunk.done||voiceChunk.done||instrumentChunk.done)throw Error('stem length mismatch');
        mixChunk.value.channels.forEach((channel,c)=>{
          if(!channel.every((sample,n)=>Math.abs(sample-voiceChunk.value.channels[c][n]-instrumentChunk.value.channels[c][n])<=2/32768))
            throw Error('vocal and instruments do not sum to mix');
        });
      }
      }
      ok(await app.finalListen(id,'Master.wav'));
      await new Promise(resolve => setTimeout(resolve,180));
      if (!app.finalExport.audio || app.finalExport.audio.currentTime<=0) throw Error('master transport did not advance');
      app.finalStop();
      if(Math.abs(master.frames/master.rate-bars*4*60/bpm)>3)throw Error('unexpected master duration');
      const midi = new Uint8Array(await file('Song.mid').arrayBuffer());
      const parsed = MusicStudioMidiParser.parseMidiFile(midi.buffer);
      if (!parsed.validation.ok) throw Error('invalid MIDI output');
      ok(await app.finalSave(id));
      return {vocal:voice?.vocal,effects:voice?.effects,instruments,master,mix,vocalStem,instrumental,
        midiBytes:midi.length,midiTracks:project().midiData.tracks.map(t=>({id:t.id,notes:t.notes.length})),
        metrics:candidate.manifest.after,revision:project().revision};
    }, {id,bars,bpm,voice,stems});
    await guideStep(id, '完成WAVを書き出す', 'mixing-export');
    console.error('Final audio rendered. Verifying delivery, restart and recovery.');
    await page.evaluate(async id => {
      const app = MusicStudio;
      if (app.finalExport.candidate) return;
      const project = app.state.projects.find(p => p.projectId === id);
      const replay = await app.finalPreview(id,project.finalExportPlan);
      if (!replay.ok) throw Error(replay.error || replay.message);
    },id);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.evaluate(async id => {
        const delivery = await MusicStudio.finalDownload(id,'Master.wav');
        if (!delivery.ok || !delivery.historySaved) throw Error(delivery.error || delivery.historyError);
      },id)
    ]);
    const output = await fs.readFile(await download.path());
    assert.equal(require('node:crypto').createHash('sha256').update(output).digest('hex'),report.master.hash);
    if(process.env.NOVA_SONG_OUTPUT) await fs.writeFile(process.env.NOVA_SONG_OUTPUT,output);
    await context.close();
    page = await open('#music-studio/mixing-export/'+id);
    const recovery = await page.evaluate(async ({id,report,lyricNotes,isInstrumental}) => {
      const app = MusicStudio, p = app.state.projects.find(p => p.projectId === id);
      if (!p || p.revision<report.revision || (!isInstrumental && p.syllableAssignments.find(record=>record.trackId==='melody')?.assignments.length!==lyricNotes) ||
          !p.finalExportDeliveries?.length || p.longWavAssets.length!==(isInstrumental?5:6)) throw Error('restart lost song state');
      const archive = await app.createLongWavArchive();
      const restored = await app.restoreLongWavArchive(archive,{settings:false});
      if (!restored.ok) throw Error(restored.error);
      const copy = restored.projects.find(x => x.projectId!==id && x.songTitle===p.songTitle);
      if (!copy || JSON.stringify(copy.midiData)!==JSON.stringify(p.midiData)) throw Error('archive lost MIDI');
      const candidate = await app.finalPreview(copy.projectId,copy.finalExportPlan);
      if (!candidate.ok) throw Error(candidate.error);
      const master = candidate.candidate.files.find(f=>f.name==='Master.wav').blob;
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await master.arrayBuffer())),
        n=>n.toString(16).padStart(2,'0')).join('');
      if (hash!==report.master.hash) throw Error('restored master differs');
      return {archiveBytes:archive.size,hash,assets:copy.longWavAssets.length};
    },{id,report,lyricNotes,isInstrumental});
    assert.deepEqual(pageErrors,[]);
    assert.deepEqual(external,[]);
    console.log(JSON.stringify({title, bpm, key:'D', bars, sections, steps, playbackTracks, report, recovery},null,2));
  } finally {
    await context?.close();
    await fs.rm(profile,{recursive:true,force:true});
  }
}
run().catch(error => { console.error(error); process.exitCode=1; });
