'use strict';
const assert = require('node:assert/strict');
const {mkdtemp, rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {chromium} = require('playwright');

const origin = new URL(process.env.NOVA_FULL_SONG_ORIGIN).origin;
assert.equal(new URL(origin).hostname, '127.0.0.1');

const cases = [
  {title:'雨の窓', brief:'変ロ長調、BPM 82の静かなピアノ曲', lyrics:'窓の雨が小さく光る', bpm:82, key:'Bb'},
  {title:'夜明けの坂', brief:'ロ長調ではなくニ短調。テンポは96', lyrics:'町の向こうに朝がくる', bpm:96, key:'Dm'},
  {title:'鈴の風', brief:'イ短調ではなくヘ長調。BPM 104', lyrics:'麦の穂が風と踊る', bpm:104, key:'F'},
  {title:'紙の舟', brief:'テンポは112ではなくBPM 88。嬰ヘ短調', lyrics:'雨上がりの川へ舟を放つ', bpm:88, key:'F#m'},
  {title:'遠い坂', brief:'変ホ長調、テンポは101。弦とピアノ', lyrics:'坂道で小さな鐘が鳴る', bpm:101, key:'Eb'},
  {title:'春の便り', brief:'BPM 120は避け、BPM 74。ハ長調', lyrics:'窓辺に春の便りを置く', bpm:74, key:'C'},
  {title:'月の堤防', brief:'ト長調を避け、ホ短調で。テンポは90', lyrics:'欠けた月を見上げて帰る', bpm:90, key:'Em'},
  {title:'青い橋', brief:'キーはD、長音階。テンポは125', lyrics:'橋の上で青い風を追う', bpm:125, key:'D'},
  {title:'丘の口笛', brief:'短調を選ばずロ長調。BPM 108', lyrics:'丘の上で口笛を吹く', bpm:108, key:'B'},
  {title:'灯のない道', brief:'嬰ハ短調、ＢＰＭ ８３', lyrics:'灯が消えた帰り道を探す', bpm:83, key:'C#m'},
  {title:'霧の港', brief:'BPM 84前後。変イ長調。静かな港の曲', lyrics:'霧の奥で船がゆれる', bpmRange:[76,92], key:'Ab'},
  {title:'夏の手紙', brief:'BPM 120とハ長調は使わない。明るく軽やかに', lyrics:'封筒の中に海の色をしまう', excludedBpm:120, excludedKey:'C'}
];

async function run(){
  const profile = await mkdtemp(join(tmpdir(),'nova-japanese-song-'));
  let context;
  async function open(){
    context = await chromium.launchPersistentContext(profile,{
      executablePath:process.env.CHROME_EXECUTABLE,
      args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']
    });
    await context.route('**/*', route => {
      const url = route.request().url();
      return url.startsWith(origin+'/') || url.startsWith('blob:') ? route.continue() : route.abort();
    });
    const page = context.pages()[0];
    await page.goto(origin+'/music-studio.html');
    await page.waitForFunction(()=>MusicStudio.state.loaded);
    return page;
  }
  try{
    let page = await open();
    const sourceId = await page.evaluate(async()=>{
      const app = MusicStudio;
      const project = app.makeProject({projectId:'japanese-acceptance-source',projectName:'検証用の原曲',
        midiData:{version:1,ppq:480,tempo:120,timeSignature:{numerator:4,denominator:4},tracks:[
          {id:'melody',part:'melody',channel:1,notes:[{id:'source-note',pitch:60,startTick:0,durationTicks:480,velocity:75}]}
        ]}});
      const repo = app.indexedDbRepository();
      await repo.put(project);
      await app.refresh();
      return project.projectId;
    });
    const rows = [];
    for(const fixture of cases){
      await page.evaluate(id=>MusicStudio.openWorkAction('assistant',id), sourceId);
      await page.locator('.music-ai-panel').waitFor();
      const row = await page.evaluate(async ({fixture,id})=>{
        const app = MusicStudio, panel = MusicStudioAIAssistantPanel;
        panel.setTab(id,'song');
        const fill = (field,value)=>{document.getElementById('aiSong'+field).value=value};
        fill('Title',fixture.title);
        fill('Bars','4');
        fill('Brief',fixture.brief);
        fill('Lyrics',fixture.lyrics);
        await panel.previewSongWithModel(id);
        const record = panel._states.get(id);
        const plan = record.state.newSongPreview;
        if(!plan || !record.songPlannerModel)return {title:fixture.title,error:record.message};
        const {bpm,key} = plan;
        const matches = (fixture.bpm===undefined || bpm===fixture.bpm) &&
          (!fixture.bpmRange || (bpm>=fixture.bpmRange[0] && bpm<=fixture.bpmRange[1])) &&
          (!fixture.key || key===fixture.key) && bpm!==fixture.excludedBpm && key!==fixture.excludedKey;
        const result = {title:fixture.title,model:record.songPlannerModel,bpm,key,matches};
        if(!matches)return result;
        await panel.generateSong(id);
        const candidates = record.songCandidates;
        if(candidates?.map(candidate=>candidate.variant).join('')!=='ABC' ||
          candidates.some(candidate=>!candidate.notes.melody.length || !candidate.phrases.every(phrase=>phrase.chords)))
          return {...result,error:record.message};
        for(const variant of ['A','B']){
          panel.chooseGeneratedSong(id,variant);
          await panel.listenGeneratedSong(id);
          if(!record.message.includes('試聴中'))return {...result,error:record.message};
        }
        const prior = app.state.projects.length;
        panel.requestSongApproval(id);
        if(app.state.projects.length!==prior)return {...result,error:'approval-preview-wrote-project'};
        await panel.confirmApprovedChange(id);
        const song = app.state.projects.find(project=>project.songTitle===fixture.title);
        if(!song || app.state.projects.length!==prior+1)return {...result,error:record.message};
        return {...result,projectId:song.projectId,musicalSettings:song.musicalSettings,midiData:song.midiData,
          variants:candidates.map(candidate=>({variant:candidate.variant,chords:candidate.chords,notes:candidate.notes.melody.length}))};
      },{fixture,id:sourceId});
      rows.push(row);
      console.log(JSON.stringify({title:row.title,model:row.model,bpm:row.bpm,key:row.key,matches:row.matches,
        variants:row.variants,error:row.error}));
    }
    await context.close();
    context = null;
    page = await open();
    const recovery = await page.evaluate(async rows=>{
      const app = MusicStudio;
      function matches(song,row){
        return song && JSON.stringify(song.musicalSettings)===JSON.stringify(row.musicalSettings) &&
          JSON.stringify(song.midiData)===JSON.stringify(row.midiData);
      }
      const source = app.state.projects.find(project=>project.projectId==='japanese-acceptance-source');
      if(source.midiData.tracks[0].notes.length!==1 || source.midiData.tracks[0].notes[0].id!=='source-note')
        throw Error('source MIDI changed');
      const restarted = rows.filter(row=>matches(app.state.projects.find(project=>project.projectId===row.projectId),row)).length;
      const archive = await app.createLongWavArchive();
      const restored = await app.restoreLongWavArchive(archive,{settings:false});
      if(!restored.ok)throw Error(restored.error);
      const restoredCount = rows.filter(row=>matches(restored.projects.find(project=>
        project.productionHistory?.at(-1)?.sourceProjectId===row.projectId),row)).length;
      return {restarted,restored:restoredCount};
    },rows.filter(row=>row.projectId));
    console.log(JSON.stringify({cases:rows.length,matchedSettings:rows.filter(row=>row.matches).length,
      saved:rows.filter(row=>row.projectId).length,...recovery}));
    assert.equal(recovery.restarted,cases.length);
    assert.equal(recovery.restored,cases.length);
  }finally{
    await context?.close();
    await rm(profile,{recursive:true,force:true});
  }
}

run().catch(error=>{ console.error(error); process.exitCode=1; });
